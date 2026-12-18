'use strict';
/* =====================================================================
   DPS SPORTS — Tennis Club Management
   ---------------------------------------------------------------------
   SETTINGS: edit these to suit the club.
   ===================================================================== */
const CLUB = {
    name: 'DPS SPORTS',
    subtitle: 'DIA PRO SPORTS',
    tagline: 'Discipline Beats Motivation',
    location: 'Aviation Social Center',
    countryCode: '233'           // local numbers like 024 123 4567 become +233 24 123 4567
};

// The club owner (main admin). Fill this in later.
// Whoever signs in with exactly this name + number becomes the owner.
// If you leave it empty, the sign-in page shows a one-time "Create the club admin" link
// until the first admin exists.
const CLUB_OWNER = { name: '', phone: '' };

// To share data between everyone's phones, paste your Firebase web config here
// (Firebase console > Project settings > Your apps > Web app). Leave null to keep
// data on this device only (good for testing).
const FIREBASE_CONFIG = null;
const FIREBASE_VERSION = '10.12.2';

// Weekly coach schedule. Day numbers: 0 Sunday … 6 Saturday.
const SCHEDULE = {
    1: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'],
    2: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'],
    3: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'],
    4: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'],
    5: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00']
};
const SESSION_MINUTES = 60;
// cap = players allowed in one time slot. A slot holds one program at a time.
const PROGRAMS = {
    'Private Lesson': { cap: 1 },
    'Group Lesson':   { cap: 8 },
    'Kids Training':  { cap: 10 },
    'Cardio Tennis':  { cap: 10 }
};
const BOOK_DAYS_AHEAD = 60;      // how far ahead members can book
const CANCEL_HOURS = 1;          // members can cancel online until this many hours before
const POINTS_ATTENDED = 10;      // points for each attended session

/* =====================================================================
   Helpers
   ===================================================================== */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const thisMonth = () => todayStr().slice(0, 7);
const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return ymd(d); };
const shiftMonth = (m, n) => { const d = parseDay(m + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
const nowISO = () => new Date().toISOString();
const startOf = b => { const [h, mi] = b.time.split(':').map(Number); const d = parseDay(b.date); d.setHours(h, mi, 0, 0); return d; };
const fmtDate = s => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = t => { const [h, m] = t.split(':').map(Number); return `${(h % 12) || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; };
const fmtMonth = m => parseDay(m + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const fmtStamp = iso => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const normName = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const nameKey = s => normName(s).toLowerCase();
function validName(s) {
    s = normName(s);
    return s.length >= 2 && s.length <= 60 && /^\p{L}[\p{L}\p{M}' .-]*$/u.test(s) && (s.match(/\p{L}/gu) || []).length >= 2;
}
function normPhone(raw) {
    let s = String(raw || '').replace(/[\s().\-]/g, '');
    if (s.startsWith('00')) s = '+' + s.slice(2);
    if (/^0\d{9}$/.test(s)) s = '+' + CLUB.countryCode + s.slice(1);
    else if (new RegExp('^' + CLUB.countryCode + '\\d{9}$').test(s)) s = '+' + s;
    if (!/^\+[1-9]\d{7,14}$/.test(s)) return null;
    if (s.startsWith('+233') && !/^\+233[235]\d{8}$/.test(s)) return null;
    return s;
}
const fmtPhone = p => p && p.startsWith('+233') && p.length === 13 ? `+233 ${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9)}` : (p || '');
const isStaff = u => !!u && (u.role === 'owner' || u.role === 'admin');
const roleLabel = r => ({ owner: 'Owner', admin: 'Admin', client: 'Member' }[r] || 'Member');

function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s); });
}

/* =====================================================================
   Data store — local device, optionally synced with Firebase Firestore
   ===================================================================== */
const COLS = ['users', 'bookings', 'messages', 'announcements', 'matches', 'reviews'];
const Store = {
    data: {}, fs: null, listeners: [],
    key: c => 'dps2_' + c,
    loadLocal() {
        for (const c of COLS) {
            try { this.data[c] = JSON.parse(localStorage.getItem(this.key(c)) || '[]'); } catch { this.data[c] = []; }
            if (!Array.isArray(this.data[c])) this.data[c] = [];
        }
    },
    saveLocal(c) {
        try { localStorage.setItem(this.key(c), JSON.stringify(this.data[c])); }
        catch { toast('Could not save on this device (storage full or blocked)'); }
    },
    async init() {
        this.loadLocal();
        // Keeps several tabs on the same device in step
        addEventListener('storage', e => { const c = COLS.find(x => this.key(x) === e.key); if (c) { this.loadLocal(); this.emit(c); } });
        if (!FIREBASE_CONFIG) return;
        try {
            const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
            await loadScript(base + 'firebase-app-compat.js');
            await loadScript(base + 'firebase-firestore-compat.js');
            firebase.initializeApp(FIREBASE_CONFIG);
            this.fs = firebase.firestore();
            await Promise.all(COLS.map(c => new Promise(res => {
                let first = true;
                this.fs.collection('dps_' + c).onSnapshot(snap => {
                    this.data[c] = snap.docs.map(d => d.data());
                    this.saveLocal(c);
                    if (first) { first = false; res(); } else this.emit(c);
                }, err => { console.error(err); toast('Cloud sync problem: ' + err.message); if (first) { first = false; res(); } });
            })));
        } catch (e) {
            console.error(e); this.fs = null;
            toast('Could not reach the cloud — working on this device only');
        }
    },
    on(fn) { this.listeners.push(fn); },
    emit(c) { this.listeners.forEach(f => f(c)); },
    all(c) { return this.data[c]; },
    get(c, id) { return this.data[c].find(x => x.id === id); },
    write(c, obj) { this.fs?.collection('dps_' + c).doc(obj.id).set(obj).catch(fsErr); },
    add(c, obj) { obj.id = obj.id || uid(c.slice(0, 3)); obj.createdAt = obj.createdAt || nowISO(); this.data[c].push(obj); this.saveLocal(c); this.write(c, obj); this.emit(c); return obj; },
    update(c, id, patch) { const o = this.get(c, id); if (!o) return null; Object.assign(o, patch, { updatedAt: nowISO() }); this.saveLocal(c); this.write(c, o); this.emit(c); return o; },
    remove(c, id) { this.data[c] = this.data[c].filter(x => x.id !== id); this.saveLocal(c); this.fs?.collection('dps_' + c).doc(id).delete().catch(fsErr); this.emit(c); },
    replaceAll(dump) {
        for (const c of COLS) {
            if (!Array.isArray(dump[c])) continue;
            this.data[c] = dump[c].filter(o => o && typeof o.id === 'string');
            this.saveLocal(c);
            this.data[c].forEach(o => this.write(c, o));
        }
        this.emit('*');
    }
};
function fsErr(e) { console.error(e); toast('Not saved to the cloud: ' + e.message); }

/* =====================================================================
   UI helpers: toast, dialog, clipboard
   ===================================================================== */
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3000); }

let closeModal = null;
function modal({ title, body, actions }) {
    return new Promise(resolve => {
        const m = $('modal');
        $('modalTitle').textContent = title;
        $('modalBody').innerHTML = body;
        const bar = $('modalActions'); bar.innerHTML = '';
        const finish = v => { m.hidden = true; closeModal = null; resolve(v); };
        closeModal = () => finish(null);
        actions.forEach(([label, val, cls]) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = cls || 'btn-outline'; b.textContent = label;
            b.onclick = () => { if (typeof val === 'function') { const r = val(); if (r !== false) finish(r); } else finish(val); };
            bar.append(b);
        });
        m.hidden = false;
        setTimeout(() => (m.querySelector('#modalBody input, #modalBody textarea, #modalBody select') || bar.lastChild)?.focus(), 30);
    });
}
$('modalClose').onclick = () => closeModal?.();
$('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal?.(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal?.(); });
const confirmBox = (msg, ok = 'Confirm', danger = false) =>
    modal({ title: 'Please confirm', body: `<p>${esc(msg)}</p>`, actions: [['Cancel', false], [ok, true, danger ? 'btn-danger' : 'btn-primary']] });

async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
    catch {
        const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
        try { document.execCommand('copy'); toast('Copied to clipboard'); } catch { toast('Copy failed'); }
        ta.remove();
    }
}
const emptyMsg = t => `<p class="empty">${esc(t)}</p>`;

/* =====================================================================
   Accounts and sign-in
   ===================================================================== */
const SESSION_KEY = 'dps2_session';
let meId = null;
const me = () => meId && Store.get('users', meId);
const users = () => Store.all('users');
const activeStaff = () => users().filter(u => isStaff(u) && u.active !== false);
const findByPhone = p => users().find(u => u.phone === p);
function ownerSeedMatches(name, phone) {
    const p = CLUB_OWNER.phone && normPhone(CLUB_OWNER.phone);
    return !!p && p === phone && nameKey(CLUB_OWNER.name) === nameKey(name);
}
function createUser({ name, phone, role = 'client', gender = '', playerType = 'Adult', weeklySessions = 0 }) {
    return Store.add('users', { name: normName(name), phone, role, gender, playerType, weeklySessions, points: 0, active: true, lastLogin: null });
}

let regMode = false;
function resetLogin() {
    regMode = false;
    $('registerExtra').hidden = true; $('loginBack').hidden = true;
    $('loginBtn').textContent = 'Continue'; $('loginTitle').textContent = 'Sign in';
    $('loginHint').textContent = 'Enter your full name and phone number. New members can sign up here too.';
    $('loginError').textContent = '';
}
$('loginBack').onclick = () => { resetLogin(); $('loginName').focus(); };
$('loginForm').addEventListener('submit', e => {
    e.preventDefault();
    const err = $('loginError'); err.textContent = '';
    const name = normName($('loginName').value), phone = normPhone($('loginPhone').value);
    if (!validName(name)) { err.textContent = 'Enter your name using letters only (at least 2 letters).'; return; }
    if (!phone) { err.textContent = 'Enter a valid phone number, e.g. 024 123 4567 or +233 24 123 4567.'; return; }
    const u = findByPhone(phone);
    if (u) {
        if (nameKey(u.name) !== nameKey(name)) { err.textContent = 'This number is registered under a different name. Check the spelling, or ask the club to update your details.'; return; }
        if (u.active === false) { err.textContent = 'This account is switched off. Please contact the club.'; return; }
        Store.update('users', u.id, { lastLogin: nowISO(), ...(ownerSeedMatches(name, phone) ? { role: 'owner' } : {}) });
        signIn(u.id); return;
    }
    if (ownerSeedMatches(name, phone)) { signIn(createUser({ name, phone, role: 'owner' }).id); return; }
    if (!regMode) {
        regMode = true;
        $('registerExtra').hidden = false; $('loginBack').hidden = false;
        $('loginTitle').textContent = 'Welcome, new member';
        $('loginHint').textContent = "We don't have this number yet. Check your details, add a little about yourself and create your account.";
        $('loginBtn').textContent = 'Create my account';
        return;
    }
    const nu = createUser({ name, phone, gender: $('regGender').value, playerType: $('regType').value });
    Store.update('users', nu.id, { lastLogin: nowISO() });
    signIn(nu.id);
    toast('Account created — welcome to ' + CLUB.name + '!');
});

$('setupLink').onclick = () => { $('loginScreen').hidden = true; $('setupScreen').hidden = false; $('setupName').focus(); };
$('setupBack').onclick = showLogin;
$('setupForm').addEventListener('submit', e => {
    e.preventDefault();
    const err = $('setupError'); err.textContent = '';
    if (activeStaff().length) { err.textContent = 'The club already has an admin. Ask them to give you admin access.'; return; }
    const name = normName($('setupName').value), phone = normPhone($('setupPhone').value);
    if (!validName(name)) { err.textContent = 'Enter a valid name (letters only).'; return; }
    if (!phone) { err.textContent = 'Enter a valid phone number.'; return; }
    const existing = findByPhone(phone);
    if (existing) {
        if (nameKey(existing.name) !== nameKey(name)) { err.textContent = 'That number belongs to a member with a different name.'; return; }
        Store.update('users', existing.id, { role: 'owner', active: true, lastLogin: nowISO() });
        signIn(existing.id);
    } else signIn(createUser({ name, phone, role: 'owner' }).id);
    toast('Admin account created');
});

function signIn(id) {
    meId = id;
    try { localStorage.setItem(SESSION_KEY, id); } catch {}
    showApp();
}
function logout(silent) {
    meId = null;
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    showLogin();
    if (!silent) toast('Signed out');
}
$('logoutBtn').onclick = () => logout();

function showLogin() {
    $('bootScreen').hidden = true; $('mainApp').hidden = true; $('setupScreen').hidden = true; $('loginScreen').hidden = false;
    resetLogin();
    $('setupLink').hidden = activeStaff().length > 0 || !!CLUB_OWNER.phone;
}
function showApp() {
    $('bootScreen').hidden = true; $('loginScreen').hidden = true; $('setupScreen').hidden = true; $('mainApp').hidden = false;
    navigate('dashboard');
}

/* =====================================================================
   Navigation + rendering
   ===================================================================== */
let view = 'dashboard', adminTab = 'bookings', attMonth = thisMonth(), activeConvo = null, aaMember = null, renderQueued = false;
function navigate(v) {
    const u = me();
    if (v === 'admin' && !isStaff(u)) v = 'dashboard';
    view = v;
    document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === v));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === v));
    render();
    window.scrollTo(0, 0);
}
function scheduleRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }
function render() {
    if (!meId) return;
    const u = me();
    if (!u || u.active === false) { logout(true); toast('You have been signed out'); return; }
    const staff = isStaff(u);
    document.body.classList.toggle('is-staff', staff);
    if (view === 'admin' && !staff) { navigate('dashboard'); return; }
    $('sideName').textContent = u.name;
    $('sideRole').textContent = roleLabel(u.role);
    renderBadges();
    ({ dashboard: renderDashboard, book: renderBook, bookings: renderMyBookings, announcements: renderAnnouncements,
       matches: renderMatches, leaderboard: renderLeaderboard, messages: renderMessages, admin: renderAdmin })[view]?.();
}

/* ---------- bookings logic ---------- */
const bookings = () => Store.all('bookings');
const isPending = b => b.status === 'booked' && startOf(b) < new Date();
function upcomingFor(id) {
    const now = new Date();
    return bookings().filter(b => b.userId === id && b.status === 'booked' && startOf(b) >= now).sort((a, b) => startOf(a) - startOf(b));
}
function slotState(date, time) {
    const list = bookings().filter(b => b.date === date && b.time === time && (b.status === 'booked' || b.status === 'attended'));
    return { program: list[0]?.programType || null, count: list.length, list };
}
function slotCheck(date, time, program) {
    const s = slotState(date, time);
    if (s.program && s.program !== program) return { ok: false, why: `Taken by ${s.program}` };
    const cap = PROGRAMS[program]?.cap ?? 1;
    if (s.count >= cap) return { ok: false, why: 'Full' };
    return { ok: true, left: cap - s.count, cap };
}
function statusBadge(b) {
    if (isPending(b)) return '<span class="badge badge-pending">awaiting check-in</span>';
    const cls = { booked: 'badge-booked', attended: 'badge-attended', cancelled: 'badge-cancelled', 'no-show': 'badge-noshow' }[b.status] || 'badge-booked';
    return `<span class="badge ${cls}">${esc(b.status)}</span>`;
}
function setBookingStatus(b, status) {
    const u = Store.get('users', b.userId);
    let delta = 0;
    if (b.status === 'attended') delta -= POINTS_ATTENDED;
    if (status === 'attended') delta += POINTS_ATTENDED;
    Store.update('bookings', b.id, { status, markedBy: me().name });
    if (u && delta) Store.update('users', u.id, { points: Math.max(0, (u.points || 0) + delta) });
}
function sessionCard(b, { showName = false, actions = '' } = {}) {
    const u = showName && Store.get('users', b.userId);
    return `<div class="booking-card">
        <div class="booking-header">${statusBadge(b)}<small>${esc(fmtDate(b.date))} · ${esc(fmtTime(b.time))}</small></div>
        ${showName ? `<p><strong>${esc(u?.name || b.userName)}</strong> <small class="muted">${esc(fmtPhone(u?.phone))}</small></p>` : ''}
        <p>${showName ? '' : '<strong>'}${esc(b.programType)}${showName ? '' : '</strong>'}${b.bookedBy && b.bookedBy !== b.userName ? ` <small class="muted">· booked by ${esc(b.bookedBy)}</small>` : ''}</p>
        ${actions ? `<div class="card-actions">${actions}</div>` : ''}
    </div>`;
}
function staffActions(b) {
    if (b.status === 'booked' && b.date > todayStr()) return `<button class="btn-small btn-ghost" data-act="staffCancel" data-id="${esc(b.id)}">Cancel</button>`;
    if (b.status === 'booked') return `<button class="btn-small btn-ok" data-act="markAttended" data-id="${esc(b.id)}">✅ Attended</button>
        <button class="btn-small btn-warn" data-act="markNoShow" data-id="${esc(b.id)}">❌ No-show</button>
        <button class="btn-small btn-ghost" data-act="staffCancel" data-id="${esc(b.id)}">Cancel</button>`;
    if (b.status === 'attended' || b.status === 'no-show' || b.status === 'cancelled') return `<button class="btn-small btn-ghost" data-act="undoStatus" data-id="${esc(b.id)}">↩ Reset to booked</button>`;
    return '';
}

/* ---------- attendance ---------- */
function attendanceFor(userId, month) {
    const days = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
    const byDay = {};
    bookings().filter(b => b.userId === userId && b.date.startsWith(month) && b.status !== 'cancelled')
        .forEach(b => (byDay[+b.date.slice(8)] ||= []).push(b));
    const stat = { attended: 0, missed: 0, booked: 0, pending: 0 };
    const cells = [];
    for (let d = 1; d <= days; d++) {
        const list = byDay[d]; let cls = 'none', label = 'No session';
        if (list) {
            if (list.some(b => b.status === 'attended')) { cls = 'present'; label = 'Attended'; }
            else if (list.some(b => b.status === 'no-show')) { cls = 'absent'; label = 'Missed'; }
            else if (list.some(isPending)) { cls = 'pending'; label = 'Awaiting check-in'; }
            else { cls = 'upcoming'; label = 'Booked'; }
            list.forEach(b => { if (b.status === 'attended') stat.attended++; else if (b.status === 'no-show') stat.missed++; else if (isPending(b)) stat.pending++; else stat.booked++; });
        }
        cells.push(`<div class="attendance-circle ${cls}" title="${esc(`${d} ${fmtMonth(month)} — ${label}${list ? ': ' + list.map(b => fmtTime(b.time) + ' ' + b.programType).join(', ') : ''}`)}">${d}</div>`);
    }
    return { html: cells.join(''), stat };
}
const attText = (name, month, s) => `Attendance — ${fmtMonth(month)}\n${name}\nAttended: ${s.attended}\nMissed: ${s.missed}\nAwaiting check-in: ${s.pending}\nStill booked: ${s.booked}`;

/* ---------- dashboard ---------- */
function renderDashboard() {
    const u = me(), staff = isStaff(u), today = todayStr();
    $('welcomeName').textContent = u.name.split(' ')[0];
    $('dashSubtitle').textContent = staff ? "Here's the club today" : "Here's your tennis overview";
    let stats;
    if (staff) {
        const bk = bookings();
        stats = [
            ['👥', 'Active members', users().filter(x => x.role === 'client' && x.active !== false).length],
            ['📅', "Today's sessions", bk.filter(b => b.date === today && b.status !== 'cancelled').length],
            ['🗓️', 'Booked next 7 days', bk.filter(b => b.status === 'booked' && b.date >= today && b.date <= addDays(today, 6)).length],
            ['⏳', 'Awaiting check-in', bk.filter(isPending).length],
            ['💬', 'Unread messages', unreadForStaff()]
        ];
        const todays = bookings().filter(b => b.date === today && b.status !== 'cancelled').sort((a, b) => a.time.localeCompare(b.time));
        $('todayLabel').textContent = fmtDate(today);
        $('todayList').innerHTML = todays.length ? todays.map(b => sessionCard(b, { showName: true, actions: staffActions(b) })).join('') : emptyMsg('No sessions today');
    } else {
        const mine = bookings().filter(b => b.userId === u.id);
        const next = upcomingFor(u.id)[0];
        stats = [
            ['🎯', 'Weekly plan', u.weeklySessions ? `${u.weeklySessions}× a week` : 'Not set'],
            ['✅', 'Attended this month', mine.filter(b => b.status === 'attended' && b.date.startsWith(thisMonth())).length],
            ['⭐', 'Points', u.points || 0],
            ['📅', 'Next session', next ? `${fmtDate(next.date)}, ${fmtTime(next.time)}` : 'None booked']
        ];
        $('monthPicker').value = attMonth;
        const a = attendanceFor(u.id, attMonth);
        $('attendanceGrid').innerHTML = a.html;
        $('attSummary').textContent = `${a.stat.attended} attended · ${a.stat.missed} missed`;
        const up = upcomingFor(u.id).slice(0, 5);
        $('upcomingSessionsList').innerHTML = up.length ? up.map(b => sessionCard(b)).join('') : emptyMsg('No upcoming sessions — book one!');
    }
    $('statsGrid').innerHTML = stats.map(([i, l, v]) => `<div class="stat-card"><div class="stat-icon">${i}</div><h3>${esc(l)}</h3><p class="stat-value">${esc(v)}</p></div>`).join('');
    const ann = sortedAnnouncements().slice(0, 3);
    $('dashboardAnnouncements').innerHTML = ann.length ? ann.map(a => announcementCard(a)).join('') : emptyMsg('No announcements');
}
$('monthPicker').addEventListener('change', e => { if (e.target.value) { attMonth = e.target.value; render(); } });

/* ---------- book ---------- */
function renderBook() {
    const u = me(), staff = isStaff(u), tomorrow = addDays(todayStr(), 1);
    const dateEl = $('bookingDate');
    dateEl.min = staff ? todayStr() : tomorrow;
    dateEl.max = addDays(todayStr(), BOOK_DAYS_AHEAD);
    const prog = $('programType');
    if (!prog.options.length) prog.innerHTML = '<option value="">Select Program</option>' + Object.keys(PROGRAMS).map(p => `<option>${esc(p)}</option>`).join('');
    if (staff) {
        const sel = $('bookingMember'), cur = sel.value;
        const list = users().filter(x => x.active !== false).sort((a, b) => a.name.localeCompare(b.name));
        sel.innerHTML = '<option value="">Choose a member</option>' + list.map(x => `<option value="${esc(x.id)}">${esc(x.name)} · ${esc(fmtPhone(x.phone))}</option>`).join('');
        sel.value = list.some(x => x.id === cur) ? cur : '';
    }
    renderTimes();
    $('availabilityGrid').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => {
        const s = SCHEDULE[d];
        return `<div class="availability-day${s?.length ? '' : ' closed'}"><h4>${DAY_NAMES[d]}</h4>${s?.length ? s.map(t => `<span>${esc(fmtTime(t))}</span>`).join('') : '<span>Closed</span>'}</div>`;
    }).join('');
}
function renderTimes() {
    const date = $('bookingDate').value, program = $('programType').value, sel = $('bookingTime'), cur = sel.value, hint = $('slotHint');
    hint.textContent = '';
    if (!date) { sel.innerHTML = '<option value="">Pick a date first</option>'; sel.disabled = true; return; }
    const slots = SCHEDULE[parseDay(date).getDay()];
    if (!slots?.length) { sel.innerHTML = '<option value="">Closed that day</option>'; sel.disabled = true; hint.textContent = 'The coach is not available on ' + DAY_NAMES[parseDay(date).getDay()] + 's.'; return; }
    sel.disabled = false;
    const now = new Date();
    sel.innerHTML = '<option value="">Select Time</option>' + slots.map(t => {
        const past = startOf({ date, time: t }) <= now;
        let label = fmtTime(t), dis = past;
        if (past) label += ' — passed';
        else if (program) { const c = slotCheck(date, t, program); if (!c.ok) { label += ' — ' + c.why; dis = true; } else if (c.cap > 1) label += ` — ${c.left} of ${c.cap} spots left`; else label += ' — open'; }
        else { const s = slotState(date, t); if (s.program) label += ` — ${s.program} (${s.count})`; }
        return `<option value="${t}"${dis ? ' disabled' : ''}>${esc(label)}</option>`;
    }).join('');
    if ([...sel.options].some(o => o.value === cur && !o.disabled)) sel.value = cur;
    if (!program) hint.textContent = 'Choose a program to see open spots.';
}
['bookingDate', 'programType'].forEach(id => $(id).addEventListener('change', renderTimes));

async function confirmBooking() {
    const u = me(), staff = isStaff(u), err = $('bookError'); err.textContent = '';
    const memberId = staff ? $('bookingMember').value : u.id;
    const member = Store.get('users', memberId);
    const date = $('bookingDate').value, time = $('bookingTime').value, programType = $('programType').value;
    if (staff && !member) { err.textContent = 'Choose which member this booking is for.'; return; }
    if (!programType || !date || !time) { err.textContent = 'Please choose a program, date and time.'; return; }
    if (!staff && date < addDays(todayStr(), 1)) { err.textContent = 'Sessions must be booked at least 1 day in advance.'; return; }
    if (date > addDays(todayStr(), BOOK_DAYS_AHEAD)) { err.textContent = `You can book up to ${BOOK_DAYS_AHEAD} days ahead.`; return; }
    if (!SCHEDULE[parseDay(date).getDay()]?.includes(time)) { err.textContent = 'That time is outside coach availability.'; return; }
    if (startOf({ date, time }) <= new Date()) { err.textContent = 'That time has already passed.'; return; }
    if (bookings().some(b => b.userId === member.id && b.date === date && b.time === time && b.status === 'booked')) { err.textContent = `${staff ? member.name + ' is' : 'You are'} already booked at that time.`; return; }
    const c = slotCheck(date, time, programType);
    if (!c.ok) { err.textContent = 'Sorry, that slot is no longer available (' + c.why.toLowerCase() + ').'; renderTimes(); return; }
    // weekly plan check (Mon–Sun week)
    let planNote = '';
    if (member.weeklySessions) {
        const d = parseDay(date), mon = addDays(date, -((d.getDay() + 6) % 7)), sun = addDays(mon, 6);
        const inWeek = bookings().filter(b => b.userId === member.id && b.date >= mon && b.date <= sun && (b.status === 'booked' || b.status === 'attended')).length;
        if (inWeek >= member.weeklySessions) planNote = `<p class="form-error">Heads up: this is session ${inWeek + 1} that week, above the ${member.weeklySessions}× weekly plan.</p>`;
    }
    const ok = await modal({
        title: 'Confirm booking',
        body: `<p><strong>${esc(programType)}</strong>${staff ? ' for <strong>' + esc(member.name) + '</strong>' : ''}<br>${esc(fmtDate(date))} at ${esc(fmtTime(time))}</p>${planNote}
               <p class="form-hint">Cancellation policy: cancel at least ${CANCEL_HOURS} hour${CANCEL_HOURS > 1 ? 's' : ''} before the session.</p>`,
        actions: [['Back', false], ['Book it', true, 'btn-primary']]
    });
    if (!ok) return;
    // re-check after the dialog in case someone else booked meanwhile
    if (!slotCheck(date, time, programType).ok) { err.textContent = 'Sorry, that slot just filled up.'; renderTimes(); return; }
    Store.add('bookings', { userId: member.id, userName: member.name, programType, date, time, status: 'booked', bookedBy: u.name });
    $('bookingTime').value = '';
    toast(`Booked: ${programType}, ${fmtDate(date)} ${fmtTime(time)}`);
}

/* ---------- my bookings ---------- */
function renderMyBookings() {
    const u = me(), f = $('bookingsMonthFilter');
    if (!f.value) f.value = thisMonth();
    const list = bookings().filter(b => b.userId === u.id && b.date.startsWith(f.value)).sort((a, b) => startOf(b) - startOf(a));
    const reviewed = new Set(Store.all('reviews').filter(r => r.userId === u.id).map(r => r.bookingId));
    $('bookingsList').innerHTML = list.length ? list.map(b => {
        let actions = '';
        if (b.status === 'booked' && startOf(b) > new Date()) {
            const lateMs = startOf(b) - Date.now();
            actions = isStaff(u) || lateMs >= CANCEL_HOURS * 3600e3
                ? `<button class="btn-danger" data-act="cancelBooking" data-id="${esc(b.id)}">Cancel</button>`
                : `<small class="muted">Less than ${CANCEL_HOURS}h to go — message the coach to cancel.</small>`;
        }
        if (b.status === 'attended' && !reviewed.has(b.id)) actions += `<button class="btn-outline btn-small" data-act="rateSession" data-id="${esc(b.id)}">⭐ Rate this session</button>`;
        return sessionCard(b, { actions });
    }).join('') : emptyMsg('No bookings in ' + fmtMonth(f.value));
}
$('bookingsMonthFilter').addEventListener('change', render);

/* ---------- announcements ---------- */
const sortedAnnouncements = () => Store.all('announcements').slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt.localeCompare(a.createdAt));
const announcementCard = (a, admin) => `<div class="announcement-card${a.pinned ? ' pinned' : ''}">
    <h4>${a.pinned ? '📌 ' : ''}${esc(a.title)}</h4><p class="pre">${esc(a.body)}</p>
    <small class="muted">${esc(a.authorName || '')}${a.authorName ? ' · ' : ''}${new Date(a.createdAt).toLocaleDateString()}</small>
    ${admin ? `<div class="card-actions"><button class="btn-small btn-ghost" data-act="pinAnnouncement" data-id="${esc(a.id)}">${a.pinned ? 'Unpin' : '📌 Pin'}</button><button class="btn-small btn-danger" data-act="deleteAnnouncement" data-id="${esc(a.id)}">Delete</button></div>` : ''}
</div>`;
function renderAnnouncements() {
    const l = sortedAnnouncements();
    $('announcementsList').innerHTML = l.length ? l.map(a => announcementCard(a)).join('') : emptyMsg('No announcements yet');
}

/* ---------- matches ---------- */
const matchCard = (m, admin) => {
    const done = m.score && m.score !== 'Upcoming';
    return `<div class="match-card">
        <div class="match-header"><span class="badge ${done ? 'badge-attended' : 'badge-booked'}">${done ? 'Completed' : 'Upcoming'}</span><small>${esc(fmtDate(m.date))}</small></div>
        <p><strong>${esc(m.category)}</strong></p><p>${esc(m.players)}</p>${done ? `<p>Score: ${esc(m.score)}</p>` : ''}
        ${admin ? `<div class="card-actions"><button class="btn-small btn-ghost" data-act="editScore" data-id="${esc(m.id)}">✏️ Score</button><button class="btn-small btn-danger" data-act="deleteMatch" data-id="${esc(m.id)}">Delete</button></div>` : ''}
    </div>`;
};
const matchesIn = month => Store.all('matches').filter(m => m.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
const matchesText = month => `Matches — ${fmtMonth(month)}\n\n` + matchesIn(month).map(m => `${m.date} - ${m.category}\n${m.players}\n${m.score && m.score !== 'Upcoming' ? 'Score: ' + m.score + '\n' : ''}---`).join('\n');
function renderMatches() {
    const f = $('matchesMonthFilter'); if (!f.value) f.value = thisMonth();
    const l = matchesIn(f.value);
    $('matchesList').innerHTML = l.length ? l.map(m => matchCard(m)).join('') : emptyMsg('No matches in ' + fmtMonth(f.value));
}
$('matchesMonthFilter').addEventListener('change', render);

/* ---------- leaderboard ---------- */
function renderLeaderboard() {
    const att = {};
    bookings().forEach(b => { if (b.status === 'attended') att[b.userId] = (att[b.userId] || 0) + 1; });
    const l = users().filter(u => u.role === 'client' && u.active !== false)
        .sort((a, b) => (b.points || 0) - (a.points || 0) || (att[b.id] || 0) - (att[a.id] || 0) || a.name.localeCompare(b.name));
    const medal = i => ['🥇', '🥈', '🥉'][i] || (i + 1);
    $('leaderList').innerHTML = l.length ? l.map((u, i) => `<div class="leader-row${u.id === meId ? ' me' : ''}"><span class="rank">${medal(i)}</span><span class="lname">${esc(u.name)}${u.id === meId ? ' (you)' : ''}</span><span class="muted">${att[u.id] || 0} session${att[u.id] === 1 ? '' : 's'}</span><strong>${u.points || 0} pts</strong></div>`).join('') : emptyMsg('No members yet');
}

/* ---------- messages ---------- */
const messages = () => Store.all('messages');
const unreadForStaff = () => messages().filter(m => !m.fromStaff && !m.readByStaff).length;
const unreadForClient = id => messages().filter(m => m.convoId === id && m.fromStaff && !m.readByClient).length;
function renderMessages() {
    const u = me(), staff = isStaff(u);
    let convo = u.id;
    if (staff) {
        $('msgSubtitle').textContent = 'Member conversations — every admin sees this inbox';
        const last = {}, unread = {};
        messages().forEach(m => { if (!last[m.convoId] || m.createdAt > last[m.convoId].createdAt) last[m.convoId] = m; if (!m.fromStaff && !m.readByStaff) unread[m.convoId] = (unread[m.convoId] || 0) + 1; });
        const ids = Object.keys(last).filter(id => Store.get('users', id)).sort((a, b) => last[b].createdAt.localeCompare(last[a].createdAt));
        if (!activeConvo || !Store.get('users', activeConvo)) activeConvo = ids[0] || null;
        $('convoList').innerHTML = ids.length ? ids.map(id => {
            const m = last[id], c = Store.get('users', id);
            return `<button class="convo${id === activeConvo ? ' active' : ''}" data-act="openConvo" data-id="${esc(id)}"><strong>${esc(c.name)}</strong>${unread[id] ? `<span class="nav-badge">${unread[id]}</span>` : ''}<small>${esc((m.fromStaff ? 'You: ' : '') + m.text.slice(0, 50))}</small></button>`;
        }).join('') : emptyMsg('No conversations yet');
        const opts = users().filter(x => x.role === 'client' && x.active !== false).sort((a, b) => a.name.localeCompare(b.name));
        $('newConvo').innerHTML = '<option value="">✉️ Message a member…</option>' + opts.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
        convo = activeConvo;
    } else {
        $('msgSubtitle').textContent = 'Direct message with your coach';
    }
    const box = $('chatMessages');
    if (!convo) { $('chatTitle').textContent = 'No conversation selected'; box.innerHTML = emptyMsg('Pick a member to start a conversation.'); $('messageInput').disabled = true; return; }
    $('messageInput').disabled = false;
    $('chatTitle').textContent = staff ? `${Store.get('users', convo).name} · ${fmtPhone(Store.get('users', convo).phone)}` : 'Coaching team';
    const list = messages().filter(m => m.convoId === convo).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.innerHTML = list.length ? list.map(m => {
        const mine = staff ? m.fromStaff : !m.fromStaff;
        return `<div class="message ${mine ? 'sent' : 'received'}"><div class="message-sender">${esc(m.senderName)}${m.fromStaff ? ' · coach' : ''}</div><div class="pre">${esc(m.text)}</div><div class="message-time">${esc(fmtStamp(m.createdAt))}</div></div>`;
    }).join('') : emptyMsg('No messages yet. Start the conversation!');
    if (atBottom || box.dataset.convo !== convo) box.scrollTop = box.scrollHeight;
    box.dataset.convo = convo;
    // mark as read
    list.filter(m => staff ? (!m.fromStaff && !m.readByStaff) : (m.fromStaff && !m.readByClient))
        .forEach(m => Store.update('messages', m.id, staff ? { readByStaff: true } : { readByClient: true }));
}
$('chatForm').addEventListener('submit', e => {
    e.preventDefault();
    const u = me(), staff = isStaff(u), input = $('messageInput'), text = input.value.trim();
    const convo = staff ? activeConvo : u.id;
    if (!text || !convo) return;
    Store.add('messages', { convoId: convo, senderId: u.id, senderName: u.name, fromStaff: staff, text, readByStaff: staff, readByClient: !staff });
    input.value = '';
    $('chatMessages').scrollTop = 1e9;
});
$('newConvo').addEventListener('change', e => { if (e.target.value) { activeConvo = e.target.value; e.target.value = ''; render(); $('messageInput').focus(); } });

function renderBadges() {
    const u = me(), staff = isStaff(u);
    const m = staff ? unreadForStaff() : unreadForClient(u.id);
    const bm = $('badgeMessages'); bm.hidden = !m; bm.textContent = m;
    const p = staff ? bookings().filter(isPending).length : 0;
    const ba = $('badgeAdmin'); ba.hidden = !p; ba.textContent = p;
}

/* =====================================================================
   Admin
   ===================================================================== */
function renderAdmin() {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === adminTab));
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-' + adminTab));
    ({ bookings: renderAdminBookings, members: renderMembers, attendance: renderAdminAttendance, announcements: renderAdminAnnouncements,
       matches: renderAdminMatches, reviews: renderReviews, data: renderData })[adminTab]();
}

function adminBookingList() {
    const d = $('abDate').value || todayStr(), scope = $('abScope').value, st = $('abStatus').value;
    let l = bookings();
    if (scope === 'day') l = l.filter(b => b.date === d);
    else if (scope === 'week') l = l.filter(b => b.date >= d && b.date <= addDays(d, 6));
    else if (scope === 'month') l = l.filter(b => b.date.startsWith(d.slice(0, 7)));
    else l = l.filter(isPending);
    if (st) l = l.filter(b => b.status === st);
    return l.sort((a, b) => startOf(a) - startOf(b));
}
function renderAdminBookings() {
    if (!$('abDate').value) $('abDate').value = todayStr();
    const l = adminBookingList();
    let html = '', lastKey = '';
    l.forEach(b => {
        const key = b.date + ' ' + b.time;
        if (key !== lastKey) { const s = slotState(b.date, b.time); html += `<h4 class="slot-head">${esc(fmtDate(b.date))} · ${esc(fmtTime(b.time))}${s.program ? ` <small class="muted">${esc(s.program)} · ${s.count}/${PROGRAMS[s.program]?.cap ?? '?'}</small>` : ''}</h4>`; lastKey = key; }
        html += sessionCard(b, { showName: true, actions: staffActions(b) });
    });
    $('adminBookingsList').innerHTML = html || emptyMsg('No bookings for this filter');
}
['abDate', 'abScope', 'abStatus'].forEach(id => $(id).addEventListener('change', render));

function canChangeRole(actor, target) {
    if (!isStaff(actor) || target.role === 'owner' || target.id === actor.id) return false;
    return true;
}
function renderMembers() {
    const actor = me(), q = $('memberSearch').value.trim().toLowerCase(), qd = q.replace(/\D/g, ''), rf = $('memberRole').value;
    const att = {};
    bookings().forEach(b => { if (b.status === 'attended') att[b.userId] = (att[b.userId] || 0) + 1; });
    const order = { owner: 0, admin: 1, client: 2 };
    const l = users().filter(u => (!q || u.name.toLowerCase().includes(q) || (qd.length >= 3 && u.phone.replace(/\D/g, '').includes(qd.replace(/^0/, ''))))
        && (!rf || (rf === 'staff' ? isStaff(u) : rf === 'client' ? u.role === 'client' && u.active !== false : u.active === false)))
        .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
    $('usersList').innerHTML = l.length ? `<div class="table-container"><table class="stack">
        <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Player</th><th>Plan</th><th>Points</th><th>Attended</th><th>Last sign-in</th><th></th></tr></thead>
        <tbody>${l.map(u => `<tr class="${u.active === false ? 'off' : ''}">
            <td data-l="Name"><strong>${esc(u.name)}</strong>${u.id === actor.id ? ' <small class="muted">(you)</small>' : ''}${u.active === false ? ' <span class="badge badge-cancelled">off</span>' : ''}</td>
            <td data-l="Phone">${esc(fmtPhone(u.phone))}</td>
            <td data-l="Role"><span class="badge ${u.role === 'owner' ? 'badge-owner' : u.role === 'admin' ? 'badge-attended' : 'badge-booked'}">${roleLabel(u.role)}</span></td>
            <td data-l="Player">${esc(u.playerType || 'Adult')}${u.gender ? ' · ' + esc(u.gender) : ''}</td>
            <td data-l="Plan">${u.weeklySessions ? u.weeklySessions + '×/wk' : '—'}</td>
            <td data-l="Points">${u.points || 0}</td>
            <td data-l="Attended">${att[u.id] || 0}</td>
            <td data-l="Last sign-in">${esc(fmtStamp(u.lastLogin))}</td>
            <td class="row-actions"><button class="btn-small btn-ghost" data-act="editMember" data-id="${esc(u.id)}">Edit</button>
                ${canChangeRole(actor, u) ? (u.role === 'admin'
                    ? `<button class="btn-small btn-warn" data-act="demote" data-id="${esc(u.id)}">Remove admin</button>`
                    : `<button class="btn-small btn-ok" data-act="promote" data-id="${esc(u.id)}">Make admin</button>`) : ''}</td>
        </tr>`).join('')}</tbody></table></div>` : emptyMsg('No members match');
}
['memberSearch', 'memberRole'].forEach(id => $(id).addEventListener('input', render));

function addMember() {
    const err = $('amError'); err.textContent = '';
    const name = normName($('amName').value), phone = normPhone($('amPhone').value), plan = Math.max(0, Math.min(14, parseInt($('amPlan').value, 10) || 0));
    if (!validName(name)) { err.textContent = 'Enter a valid name (letters only).'; return; }
    if (!phone) { err.textContent = 'Enter a valid phone number.'; return; }
    const ex = findByPhone(phone);
    if (ex) { err.textContent = `That number already belongs to ${ex.name}.`; return; }
    createUser({ name, phone, playerType: $('amType').value, weeklySessions: plan });
    $('amName').value = ''; $('amPhone').value = ''; $('amPlan').value = '0';
    toast(`${name} added. They can sign in with this name and number.`);
}

async function editMember(id) {
    const u = Store.get('users', id), actor = me();
    if (!u) return;
    if (u.role === 'owner' && actor.role !== 'owner') { toast("Only the owner can edit the owner's details"); return; }
    const lockActive = u.role === 'owner' || u.id === actor.id;
    const res = await modal({
        title: 'Edit ' + u.name,
        body: `<div class="form-group"><label for="emName">Full name</label><input id="emName" value="${esc(u.name)}" maxlength="60"></div>
            <div class="form-group"><label for="emPhone">Phone</label><input id="emPhone" type="tel" value="${esc(fmtPhone(u.phone))}" maxlength="20"></div>
            <div class="form-row">
              <div class="form-group"><label for="emType">Player</label><select id="emType"><option${u.playerType === 'Adult' ? ' selected' : ''}>Adult</option><option${u.playerType === 'Kid' ? ' selected' : ''}>Kid</option></select></div>
              <div class="form-group"><label for="emGender">Gender</label><select id="emGender"><option value="">Not given</option><option${u.gender === 'Male' ? ' selected' : ''}>Male</option><option${u.gender === 'Female' ? ' selected' : ''}>Female</option></select></div>
            </div>
            <div class="form-row">
              <div class="form-group"><label for="emPlan">Sessions a week</label><input id="emPlan" type="number" min="0" max="14" value="${u.weeklySessions || 0}"></div>
              <div class="form-group"><label for="emPoints">Points</label><input id="emPoints" type="number" min="0" value="${u.points || 0}"></div>
            </div>
            <label class="check"><input type="checkbox" id="emActive"${u.active !== false ? ' checked' : ''}${lockActive ? ' disabled' : ''}> Account switched on (can sign in)</label>
            <p class="form-error" id="emError"></p>`,
        actions: [['Cancel', null], ['Save', () => {
            const e = $('emError'), name = normName($('emName').value), phone = normPhone($('emPhone').value);
            if (!validName(name)) { e.textContent = 'Enter a valid name.'; return false; }
            if (!phone) { e.textContent = 'Enter a valid phone number.'; return false; }
            const other = findByPhone(phone);
            if (other && other.id !== u.id) { e.textContent = `That number already belongs to ${other.name}.`; return false; }
            return { name, phone, playerType: $('emType').value, gender: $('emGender').value,
                weeklySessions: Math.max(0, Math.min(14, parseInt($('emPlan').value, 10) || 0)),
                points: Math.max(0, parseInt($('emPoints').value, 10) || 0),
                active: lockActive ? true : $('emActive').checked };
        }, 'btn-primary']]
    });
    if (!res) return;
    Store.update('users', u.id, res);
    toast('Saved');
}

function renderAdminAttendance() {
    const mEl = $('aaMonth'); if (!mEl.value) mEl.value = thisMonth();
    const month = mEl.value;
    const list = users().filter(u => u.role === 'client' && u.active !== false).sort((a, b) => a.name.localeCompare(b.name));
    const rows = list.map(u => ({ u, s: attendanceFor(u.id, month).stat }));
    $('adminAttendanceList').innerHTML = rows.length ? `<div class="table-container"><table class="stack"><thead><tr><th>Member</th><th>Attended</th><th>Missed</th><th>Awaiting</th><th>Booked</th><th>Rate</th><th></th></tr></thead><tbody>
        ${rows.map(({ u, s }) => { const done = s.attended + s.missed; return `<tr${u.id === aaMember ? ' class="sel"' : ''}><td data-l="Member"><strong>${esc(u.name)}</strong></td><td data-l="Attended">${s.attended}</td><td data-l="Missed">${s.missed}</td><td data-l="Awaiting">${s.pending}</td><td data-l="Booked">${s.booked}</td><td data-l="Rate">${done ? Math.round(s.attended / done * 100) + '%' : '—'}</td><td class="row-actions"><button class="btn-small btn-ghost" data-act="aaView" data-id="${esc(u.id)}">View</button></td></tr>`; }).join('')}
        </tbody></table></div>` : emptyMsg('No members yet');
    const sel = aaMember && Store.get('users', aaMember);
    if (sel) {
        const a = attendanceFor(sel.id, month);
        const bl = bookings().filter(b => b.userId === sel.id && b.date.startsWith(month) && b.status !== 'cancelled').sort((x, y) => startOf(x) - startOf(y));
        $('aaDetail').innerHTML = `<div class="card"><div class="card-header"><h3>${esc(sel.name)} — ${esc(fmtMonth(month))}</h3><button class="btn-small btn-ghost" data-act="aaClose">Close</button></div>
            <div class="attendance-grid">${a.html}</div>
            <div class="sessions-list">${bl.map(b => sessionCard(b, { actions: staffActions(b) })).join('') || emptyMsg('No sessions this month')}</div></div>`;
    } else $('aaDetail').innerHTML = '';
}
$('aaMonth').addEventListener('change', render);

function renderAdminAnnouncements() {
    const l = sortedAnnouncements();
    $('adminAnnouncementsList').innerHTML = l.length ? l.map(a => announcementCard(a, true)).join('') : emptyMsg('No announcements yet');
}
function createAnnouncement() {
    const title = $('announcementTitle').value.trim(), body = $('announcementBody').value.trim();
    if (!title || !body) { toast('Please enter a title and a message'); return; }
    Store.add('announcements', { title, body, pinned: $('announcementPin').checked, authorName: me().name });
    $('announcementTitle').value = ''; $('announcementBody').value = ''; $('announcementPin').checked = false;
    toast('Announcement posted');
}

function renderAdminMatches() {
    const f = $('dailyMatchesMonth'); if (!f.value) f.value = thisMonth();
    if (!$('matchDate').value) $('matchDate').value = todayStr();
    const l = matchesIn(f.value);
    $('dailyMatchesList').innerHTML = l.length ? l.map(m => matchCard(m, true)).join('') : emptyMsg('No matches in ' + fmtMonth(f.value));
}
$('dailyMatchesMonth').addEventListener('change', render);
function addMatch() {
    const date = $('matchDate').value, category = $('matchCategory').value, players = $('matchPlayers').value.trim(), score = $('matchScore').value.trim();
    if (!date || !players) { toast('Please fill in the date and players'); return; }
    Store.add('matches', { date, category, players, score: score || 'Upcoming', addedBy: me().name });
    $('matchPlayers').value = ''; $('matchScore').value = '';
    $('dailyMatchesMonth').value = date.slice(0, 7);
    toast('Match added');
}

function renderReviews() {
    const l = Store.all('reviews').slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const avg = l.length ? l.reduce((s, r) => s + r.rating, 0) / l.length : 0;
    const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
    $('reviewsList').innerHTML = l.length ? `<div class="card review-sum"><span class="stars">${stars(Math.round(avg))}</span><strong>${avg.toFixed(1)} / 5</strong><span class="muted">from ${l.length} review${l.length > 1 ? 's' : ''}</span></div>` +
        l.map(r => { const b = Store.get('bookings', r.bookingId); return `<div class="card"><div class="card-header"><h4>${esc(r.userName)}</h4><span class="stars">${stars(r.rating)}</span></div>
            ${b ? `<p class="muted">${esc(b.programType)} · ${esc(fmtDate(b.date))}</p>` : ''}${r.comment ? `<p class="pre">${esc(r.comment)}</p>` : ''}
            <div class="card-actions"><small class="muted">${new Date(r.createdAt).toLocaleDateString()}</small><button class="btn-small btn-danger" data-act="deleteReview" data-id="${esc(r.id)}">Delete</button></div></div>`; }).join('')
        : emptyMsg('No reviews yet. Members can rate sessions they attended from My Bookings.');
}
async function rateSession(id) {
    const b = Store.get('bookings', id); if (!b) return;
    const res = await modal({
        title: 'Rate your session',
        body: `<p>${esc(b.programType)} · ${esc(fmtDate(b.date))}</p>
            <div class="star-input" role="radiogroup" aria-label="Rating">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="rate" id="rate${n}" value="${n}"><label for="rate${n}" title="${n} star${n > 1 ? 's' : ''}">★</label>`).join('')}</div>
            <div class="form-group"><label for="rateText">Comment (optional)</label><textarea id="rateText" rows="3" maxlength="1000"></textarea></div><p class="form-error" id="rateErr"></p>`,
        actions: [['Cancel', null], ['Send review', () => {
            const r = document.querySelector('input[name=rate]:checked');
            if (!r) { $('rateErr').textContent = 'Pick a star rating.'; return false; }
            return { rating: +r.value, comment: $('rateText').value.trim() };
        }, 'btn-primary']]
    });
    if (!res) return;
    Store.add('reviews', { ...res, bookingId: b.id, userId: me().id, userName: me().name });
    toast('Thanks for your review!');
}

function renderData() {
    $('storageMode').innerHTML = Store.fs
        ? '☁️ <strong>Cloud sync is on.</strong> Everyone using the app sees the same data.'
        : '📱 <strong>This device only.</strong> Data is saved in this browser. To share bookings between members and admins, add your Firebase settings at the top of <code>script.js</code>. Download a backup regularly.';
    $('dataCounts').innerHTML = COLS.map(c => `<div><b>${Store.all(c).length}</b><span>${c}</span></div>`).join('');
}
function exportData() {
    const dump = { app: 'dps-sports', version: 2, exportedAt: nowISO() };
    COLS.forEach(c => dump[c] = Store.all(c));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' }));
    a.download = `dps-backup-${todayStr()}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$('importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    let dump;
    try { dump = JSON.parse(await f.text()); } catch { toast('That file is not a valid backup'); return; }
    if (dump?.app !== 'dps-sports') { toast('That file is not a DPS Sports backup'); return; }
    if (!(await confirmBox(`Replace all current data with the backup from ${dump.exportedAt ? new Date(dump.exportedAt).toLocaleString() : 'this file'}? This can't be undone.`, 'Replace data', true))) return;
    Store.replaceAll(dump);
    if (!me()) { logout(true); return; }
    toast('Backup restored');
});

/* =====================================================================
   Click actions (one delegated handler)
   ===================================================================== */
const ACTIONS = {
    confirmBooking,
    attPrev: () => { attMonth = shiftMonth(attMonth, -1); render(); },
    attNext: () => { attMonth = shiftMonth(attMonth, 1); render(); },
    copyAttendance: () => { const u = me(); copyText(attText(u.name, attMonth, attendanceFor(u.id, attMonth).stat)); },
    copyBookings: () => {
        const u = me(), m = $('bookingsMonthFilter').value;
        const l = bookings().filter(b => b.userId === u.id && b.date.startsWith(m)).sort((a, b) => startOf(a) - startOf(b));
        copyText(`My Bookings — ${fmtMonth(m)}\n${u.name}\n\n` + l.map(b => `${b.date} ${b.time} - ${b.programType} - ${isPending(b) ? 'awaiting check-in' : b.status}`).join('\n'));
    },
    copyMatches: () => copyText(matchesText($('matchesMonthFilter').value)),
    copyMatchesAdmin: () => copyText(matchesText($('dailyMatchesMonth').value)),
    copyAdminBookings: () => copyText('Bookings\n\n' + adminBookingList().map(b => { const u = Store.get('users', b.userId); return `${b.date} ${b.time} - ${u?.name || b.userName} (${fmtPhone(u?.phone)}) - ${b.programType} - ${isPending(b) ? 'awaiting check-in' : b.status}`; }).join('\n')),
    copyAdminAttendance: () => {
        const m = $('aaMonth').value;
        copyText(`Attendance — ${fmtMonth(m)}\n\n` + users().filter(u => u.role === 'client' && u.active !== false).sort((a, b) => a.name.localeCompare(b.name))
            .map(u => { const s = attendanceFor(u.id, m).stat; return `${u.name}: attended ${s.attended}, missed ${s.missed}, awaiting ${s.pending}, booked ${s.booked}`; }).join('\n'));
    },
    cancelBooking: async id => {
        const b = Store.get('bookings', id); if (!b) return;
        if (!isStaff(me()) && startOf(b) - Date.now() < CANCEL_HOURS * 3600e3) { toast(`Too late to cancel online — message the coach`); return; }
        if (!(await confirmBox(`Cancel ${b.programType} on ${fmtDate(b.date)} at ${fmtTime(b.time)}?`, 'Cancel booking', true))) return;
        Store.update('bookings', id, { status: 'cancelled', cancelledBy: me().name, cancelledAt: nowISO() });
        toast('Booking cancelled');
    },
    staffCancel: async id => {
        const b = Store.get('bookings', id); if (!b) return;
        if (!(await confirmBox(`Cancel ${b.userName}'s ${b.programType} on ${fmtDate(b.date)}?`, 'Cancel booking', true))) return;
        Store.update('bookings', id, { status: 'cancelled', cancelledBy: me().name, cancelledAt: nowISO() });
        toast('Booking cancelled');
    },
    markAttended: id => { const b = Store.get('bookings', id); if (b) { setBookingStatus(b, 'attended'); toast(`${b.userName} marked attended (+${POINTS_ATTENDED} pts)`); } },
    markNoShow: id => { const b = Store.get('bookings', id); if (b) { setBookingStatus(b, 'no-show'); toast(`${b.userName} marked as no-show`); } },
    undoStatus: id => { const b = Store.get('bookings', id); if (b) { setBookingStatus(b, 'booked'); toast('Reset to booked'); } },
    rateSession,
    openConvo: id => { activeConvo = id; render(); $('messageInput').focus(); },
    addMember, editMember,
    promote: async id => {
        const u = Store.get('users', id); if (!u || !canChangeRole(me(), u)) return;
        if (!(await confirmBox(`Make ${u.name} an admin? They will be able to manage bookings, members, news and other admins.`, 'Make admin'))) return;
        Store.update('users', id, { role: 'admin', promotedBy: me().name });
        toast(`${u.name} is now an admin`);
    },
    demote: async id => {
        const u = Store.get('users', id); if (!u || !canChangeRole(me(), u)) return;
        if (!(await confirmBox(`Remove admin access from ${u.name}? They stay a member.`, 'Remove admin', true))) return;
        Store.update('users', id, { role: 'client' });
        toast(`${u.name} is now a member`);
    },
    aaView: id => { aaMember = id; render(); $('aaDetail').scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    aaClose: () => { aaMember = null; render(); },
    createAnnouncement,
    pinAnnouncement: id => { const a = Store.get('announcements', id); if (a) Store.update('announcements', id, { pinned: !a.pinned }); },
    deleteAnnouncement: async id => { if (await confirmBox('Delete this announcement?', 'Delete', true)) Store.remove('announcements', id); },
    addMatch,
    editScore: async id => {
        const m = Store.get('matches', id); if (!m) return;
        const s = await modal({ title: 'Match score', body: `<p>${esc(m.players)}</p><div class="form-group"><label for="scoreIn">Score (empty = upcoming)</label><input id="scoreIn" value="${esc(m.score === 'Upcoming' ? '' : m.score)}" maxlength="60"></div>`,
            actions: [['Cancel', null], ['Save', () => $('scoreIn').value.trim() || 'Upcoming', 'btn-primary']] });
        if (s) Store.update('matches', id, { score: s });
    },
    deleteMatch: async id => { if (await confirmBox('Delete this match?', 'Delete', true)) Store.remove('matches', id); },
    deleteReview: async id => { if (await confirmBox('Delete this review?', 'Delete', true)) Store.remove('reviews', id); },
    exportData
};
document.addEventListener('click', e => {
    const go = e.target.closest('[data-go]');
    if (go) { navigate(go.dataset.go); return; }
    const nav = e.target.closest('.nav-item');
    if (nav) { navigate(nav.dataset.view); return; }
    const tab = e.target.closest('.admin-tab');
    if (tab) { adminTab = tab.dataset.tab; render(); return; }
    const a = e.target.closest('[data-act]');
    if (a && ACTIONS[a.dataset.act]) ACTIONS[a.dataset.act](a.dataset.id);
});

/* =====================================================================
   Start
   ===================================================================== */
function applyClub() {
    document.querySelectorAll('.club-name').forEach(el => el.textContent = CLUB.name);
    document.querySelectorAll('.club-subtitle').forEach(el => el.textContent = CLUB.subtitle);
    document.querySelectorAll('.club-tagline').forEach(el => el.textContent = CLUB.tagline);
    document.querySelectorAll('.club-location').forEach(el => el.textContent = CLUB.location);
}
async function boot() {
    applyClub();
    await Store.init();
    Store.on(scheduleRender);
    let sid = null;
    try { sid = localStorage.getItem(SESSION_KEY); } catch {}
    const u = sid && Store.get('users', sid);
    if (u && u.active !== false) { meId = u.id; showApp(); } else showLogin();
}
boot();
