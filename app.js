/* ═══════════════════════════════════════════════════════════════
   APPARI — app.js
   Gestión Financiera Personal | Vanilla JS + IndexedDB
   ═══════════════════════════════════════════════════════════════ */

'use strict';

/* ────────────────────────────────────────────────────────────────
   1. STATE & CONSTANTS
────────────────────────────────────────────────────────────────── */
const APP_VERSION   = '1.0.0';
const DB_NAME       = 'AppariDB';
const DB_VERSION    = 1;
const STORES        = { TRANSACTIONS: 'transactions', GOALS: 'goals', SETTINGS: 'settings' };
const CATEGORY_ICONS = {
  'Salario':'💼','Negocio':'🏢','Inversión':'📈','Freelance':'💻',
  'Alimentación':'🍽️','Transporte':'🚗','Vivienda':'🏠','Salud':'❤️',
  'Educación':'📚','Entretenimiento':'🎬','Servicios':'💡','Ropa':'👕',
  'Ahorro':'💰','Otros':'📌'
};
const MONTHS_ES = ['enero','febrero','marzo','abril','mayo','junio',
                   'julio','agosto','septiembre','octubre','noviembre','diciembre'];

const state = {
  db: null,
  pinSetup: false,    // whether PIN exists
  pinBuffer: '',
  pinConfirmBuffer: '',
  pinStep: 'enter',   // 'create' | 'confirm' | 'enter'
  transactions: [],
  goals: [],
};

/* ────────────────────────────────────────────────────────────────
   2. INDEXEDDB LAYER
────────────────────────────────────────────────────────────────── */
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORES.TRANSACTIONS)) {
        const ts = db.createObjectStore(STORES.TRANSACTIONS, { keyPath:'id', autoIncrement:true });
        ts.createIndex('date','date',{ unique:false });
        ts.createIndex('type','type',{ unique:false });
      }
      if (!db.objectStoreNames.contains(STORES.GOALS)) {
        db.createObjectStore(STORES.GOALS, { keyPath:'id', autoIncrement:true });
      }
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS);
      }
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror   = e => reject(e.target.error);
  });
}

function dbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx  = state.db.transaction(storeName,'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}
function dbSet(storeName, value, key) {
  return new Promise((resolve, reject) => {
    const tx  = state.db.transaction(storeName,'readwrite');
    const req = key !== undefined
      ? tx.objectStore(storeName).put(value, key)
      : tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}
function dbAdd(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx  = state.db.transaction(storeName,'readwrite');
    const req = tx.objectStore(storeName).add(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}
function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx  = state.db.transaction(storeName,'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });
}
function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx  = state.db.transaction(storeName,'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}

/* ────────────────────────────────────────────────────────────────
   3. PIN SECURITY MODULE
────────────────────────────────────────────────────────────────── */
// Simple obfuscation (not cryptographic — for local privacy)
function hashPin(pin) {
  let h = 0;
  for (let i=0; i<pin.length; i++) { h = (h*31 + pin.charCodeAt(i)) >>> 0; }
  return `appari_${h}_${pin.length}`;
}

async function loadPinState() {
  const saved = await dbGet(STORES.SETTINGS, 'pin');
  state.pinSetup = !!saved;
}

async function verifyPin(pin) {
  const saved = await dbGet(STORES.SETTINGS, 'pin');
  return saved === hashPin(pin);
}

async function savePin(pin) {
  await dbSet(STORES.SETTINGS, hashPin(pin), 'pin');
}

/* ── PIN UI ── */
function renderPinDots(buffer) {
  const dots = document.querySelectorAll('#pin-dots .dot');
  dots.forEach((d, i) => d.classList.toggle('filled', i < buffer.length));
}

function setPinInstruction(text) {
  document.getElementById('pin-instruction-text').textContent = text;
}
function setPinError(text) {
  const el = document.getElementById('pin-error');
  el.textContent = text;
  el.style.animation = 'none';
  requestAnimationFrame(() => { el.style.animation = ''; });
}

function initPinScreen() {
  if (state.pinSetup) {
    state.pinStep = 'enter';
    setPinInstruction('Ingresa tu PIN de seguridad.');
  } else {
    state.pinStep = 'create';
    setPinInstruction('Bienvenido a Appari. Crea tu PIN de 4 dígitos.');
  }
  state.pinBuffer = '';
  renderPinDots('');
}

async function handlePinKey(val) {
  if (state.pinBuffer.length >= 4) return;
  state.pinBuffer += val;
  renderPinDots(state.pinBuffer);
  if (state.pinBuffer.length < 4) return;

  // Tiny delay for UX
  await delay(180);

  if (state.pinStep === 'enter') {
    const ok = await verifyPin(state.pinBuffer);
    if (ok) {
      unlockApp();
    } else {
      setPinError('PIN incorrecto. Intenta de nuevo.');
      state.pinBuffer = '';
      renderPinDots('');
    }

  } else if (state.pinStep === 'create') {
    state.pinConfirmBuffer = state.pinBuffer;
    state.pinBuffer = '';
    renderPinDots('');
    state.pinStep = 'confirm';
    setPinInstruction('Confirma tu PIN de 4 dígitos.');

  } else if (state.pinStep === 'confirm') {
    if (state.pinBuffer === state.pinConfirmBuffer) {
      await savePin(state.pinBuffer);
      state.pinSetup = true;
      setPinError('');
      unlockApp();
    } else {
      setPinError('Los PINes no coinciden. Inténtalo de nuevo.');
      state.pinBuffer = '';
      state.pinConfirmBuffer = '';
      renderPinDots('');
      state.pinStep = 'create';
      setPinInstruction('Crea tu PIN de 4 dígitos.');
    }
  }
}

function handlePinDel() {
  if (state.pinBuffer.length === 0) return;
  state.pinBuffer = state.pinBuffer.slice(0,-1);
  renderPinDots(state.pinBuffer);
}

/* ────────────────────────────────────────────────────────────────
   4. NAVIGATION — SCREEN TRANSITIONS
────────────────────────────────────────────────────────────────── */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.remove('active','fade-in');
    s.style.display = 'none';
    s.style.opacity = '0';
  });
  const target = document.getElementById(id);
  target.style.display = 'flex';
  requestAnimationFrame(() => {
    target.classList.add('active','fade-in');
  });
}

function unlockApp() {
  showScreen('screen-dashboard');
  loadData();
}

function lockApp() {
  state.pinBuffer = '';
  showScreen('screen-pin');
  initPinScreen();
}

/* ────────────────────────────────────────────────────────────────
   5. DATA LAYER
────────────────────────────────────────────────────────────────── */
async function loadData() {
  [state.transactions, state.goals] = await Promise.all([
    dbGetAll(STORES.TRANSACTIONS),
    dbGetAll(STORES.GOALS)
  ]);
  renderDashboard();
}

function getCurrentMonthData() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  return state.transactions.filter(t => {
    const d = new Date(t.date);
    return d.getFullYear()===y && d.getMonth()===m;
  });
}

/* ────────────────────────────────────────────────────────────────
   6. DASHBOARD RENDER
────────────────────────────────────────────────────────────────── */
function renderDashboard() {
  // Month label
  const now = new Date();
  document.getElementById('current-month-label').textContent =
    `${MONTHS_ES[now.getMonth()]} ${now.getFullYear()}`;

  const monthly = getCurrentMonthData();
  const totalIncome  = monthly.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  const totalExpense = monthly.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
  const balance = totalIncome - totalExpense;

  document.getElementById('hero-balance').textContent = formatCurrency(balance);
  document.getElementById('total-income').textContent  = formatCurrency(totalIncome);
  document.getElementById('total-expense').textContent = formatCurrency(totalExpense);

  renderGoalsPreview();
  renderTransactions();
}

function renderGoalsPreview() {
  const container = document.getElementById('goals-preview');
  if (state.goals.length===0) {
    container.innerHTML = '<p class="empty-state">Sin metas definidas. ¡Crea tu primera meta!</p>';
    return;
  }
  container.innerHTML = state.goals.slice(0,3).map(g=>goalCardHTML(g,true)).join('');
}

function renderGoalsFull() {
  const container = document.getElementById('goals-full-list');
  if (state.goals.length===0) {
    container.innerHTML = '<p class="empty-state">Sin metas aún.</p>';
    return;
  }
  container.innerHTML = state.goals.map(g=>goalCardHTML(g,false)).join('');
  // Bind delete/add buttons
  container.querySelectorAll('[data-delete-goal]').forEach(btn => {
    btn.addEventListener('click', () => deleteGoal(+btn.dataset.deleteGoal));
  });
  container.querySelectorAll('[data-add-goal]').forEach(btn => {
    btn.addEventListener('click', () => promptAddToGoal(+btn.dataset.addGoal));
  });
}

function goalCardHTML(g, preview) {
  const pct = Math.min(100, Math.round((g.current/g.target)*100));
  const deadlineText = g.deadline ? `Meta: ${formatDate(g.deadline)}` : '';
  const actions = !preview ? `
    <div class="goal-actions">
      <button class="goal-action-btn" data-add-goal="${g.id}">+ Agregar ahorro</button>
      <button class="goal-action-btn goal-delete-btn" data-delete-goal="${g.id}">Eliminar</button>
    </div>` : '';
  return `
  <div class="goal-card">
    <div class="goal-card-header">
      <span class="goal-name">${escapeHTML(g.name)}</span>
      <span class="goal-percent">${pct}%</span>
    </div>
    <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
    <div class="goal-amounts">S/ ${fmt(g.current)} de S/ ${fmt(g.target)}</div>
    ${deadlineText ? `<div class="goal-deadline">${deadlineText}</div>`:''}
    ${actions}
  </div>`;
}

function renderTransactions() {
  const container = document.getElementById('transactions-list');
  const monthly = getCurrentMonthData()
    .sort((a,b) => new Date(b.date)-new Date(a.date))
    .slice(0,20);

  if (monthly.length===0) {
    container.innerHTML = '<p class="empty-state">Sin movimientos este mes.</p>';
    return;
  }
  container.innerHTML = monthly.map(t=>`
    <div class="txn-item">
      <div class="txn-icon ${t.type}">${CATEGORY_ICONS[t.category]||'📌'}</div>
      <div class="txn-info">
        <div class="txn-desc">${escapeHTML(t.description)}</div>
        <div class="txn-cat">${escapeHTML(t.category)}${t.notes?` · ${escapeHTML(t.notes)}`:''}</div>
      </div>
      <div class="txn-right">
        <div class="txn-amount ${t.type}">${t.type==='income'?'+':'−'} S/ ${fmt(t.amount)}</div>
        <div class="txn-date">${formatDate(t.date)}</div>
      </div>
      <button class="txn-delete" data-del-txn="${t.id}" title="Eliminar">✕</button>
    </div>
  `).join('');

  container.querySelectorAll('[data-del-txn]').forEach(btn => {
    btn.addEventListener('click', () => deleteTransaction(+btn.dataset.delTxn));
  });
}

/* ────────────────────────────────────────────────────────────────
   7. TRANSACTIONS
────────────────────────────────────────────────────────────────── */
function openMovementModal(defaultType='income') {
  setMovementType(defaultType);
  document.getElementById('movement-desc').value   = '';
  document.getElementById('movement-amount').value = '';
  document.getElementById('movement-notes').value  = '';
  document.getElementById('movement-date').value   = todayISO();
  openModal('modal-movement');
}

function setMovementType(type) {
  document.getElementById('movement-type').value = type;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === type);
  });
}

async function handleMovementSubmit(e) {
  e.preventDefault();
  const type   = document.getElementById('movement-type').value;
  const desc   = document.getElementById('movement-desc').value.trim();
  const amount = parseFloat(document.getElementById('movement-amount').value);
  const cat    = document.getElementById('movement-category').value;
  const date   = document.getElementById('movement-date').value;
  const notes  = document.getElementById('movement-notes').value.trim();

  if (!desc || isNaN(amount)||amount<=0 || !date) { toast('Completa todos los campos requeridos.','error'); return; }

  const txn = { type, description:desc, amount, category:cat, date, notes, createdAt: Date.now() };
  const id  = await dbAdd(STORES.TRANSACTIONS, txn);
  txn.id = id;
  state.transactions.push(txn);
  closeModal('modal-movement');
  renderDashboard();
  toast(`${type==='income'?'Ingreso':'Egreso'} registrado exitosamente.`, 'success');
}

async function deleteTransaction(id) {
  await dbDelete(STORES.TRANSACTIONS, id);
  state.transactions = state.transactions.filter(t=>t.id!==id);
  renderDashboard();
  toast('Movimiento eliminado.','info');
}

/* ────────────────────────────────────────────────────────────────
   8. SAVINGS GOALS
────────────────────────────────────────────────────────────────── */
async function handleGoalSubmit(e) {
  e.preventDefault();
  const name     = document.getElementById('goal-name').value.trim();
  const target   = parseFloat(document.getElementById('goal-target').value);
  const current  = parseFloat(document.getElementById('goal-current').value)||0;
  const deadline = document.getElementById('goal-deadline').value;

  if (!name || isNaN(target)||target<=0) { toast('Ingresa un nombre y monto válido.','error'); return; }

  const goal = { name, target, current, deadline, createdAt:Date.now() };
  const id   = await dbAdd(STORES.GOALS, goal);
  goal.id = id;
  state.goals.push(goal);
  document.getElementById('form-goal').reset();
  renderGoalsFull();
  renderGoalsPreview();
  toast('Meta creada exitosamente.', 'success');
}

async function deleteGoal(id) {
  await dbDelete(STORES.GOALS, id);
  state.goals = state.goals.filter(g=>g.id!==id);
  renderGoalsFull();
  renderGoalsPreview();
  toast('Meta eliminada.','info');
}

function promptAddToGoal(id) {
  const goal = state.goals.find(g=>g.id===id);
  if (!goal) return;
  const val = prompt(`¿Cuánto quieres agregar a "${goal.name}"? (S/)`);
  const amount = parseFloat(val);
  if (isNaN(amount)||amount<=0) return;
  addToGoal(id, amount);
}

async function addToGoal(id, amount) {
  const goal = state.goals.find(g=>g.id===id);
  if (!goal) return;
  goal.current = Math.min(goal.target, goal.current + amount);
  await dbSet(STORES.GOALS, goal);
  renderGoalsFull();
  renderGoalsPreview();
  toast(`S/ ${fmt(amount)} agregados a "${goal.name}".`, 'success');
}

/* ────────────────────────────────────────────────────────────────
   9. EXPORT CSV
────────────────────────────────────────────────────────────────── */
function exportCSV() {
  const rows = [
    ['ID','Fecha','Tipo','Descripción','Categoría','Monto','Notas']
  ];
  state.transactions
    .sort((a,b)=>new Date(a.date)-new Date(b.date))
    .forEach(t => rows.push([
      t.id, t.date,
      t.type==='income'?'Ingreso':'Egreso',
      `"${t.description.replace(/"/g,'""')}"`,
      t.category,
      t.amount.toFixed(2),
      `"${(t.notes||'').replace(/"/g,'""')}"`
    ]));

  const csv = rows.map(r=>r.join(',')).join('\n');
  const blob = new Blob(['\uFEFF'+csv], { type:'text/csv;charset=utf-8;' });
  downloadBlob(blob, `appari_${todayISO()}.csv`);
  toast('CSV exportado exitosamente.','success');
}

/* ────────────────────────────────────────────────────────────────
   10. PDF REPORT
────────────────────────────────────────────────────────────────── */
function generatePDF() {
  const now   = new Date();
  const month = MONTHS_ES[now.getMonth()];
  const year  = now.getFullYear();
  const monthly = getCurrentMonthData();
  const income  = monthly.filter(t=>t.type==='income');
  const expense = monthly.filter(t=>t.type==='expense');
  const totalIn = income.reduce((s,t)=>s+t.amount,0);
  const totalEx = expense.reduce((s,t)=>s+t.amount,0);
  const balance = totalIn - totalEx;

  // Categories breakdown
  const catMap = {};
  expense.forEach(t=>{
    catMap[t.category] = (catMap[t.category]||0) + t.amount;
  });
  const catEntries = Object.entries(catMap).sort((a,b)=>b[1]-a[1]);
  const maxCat = catEntries[0]?.[1] || 1;

  // Goals
  const goalsHTML = state.goals.map(g=>{
    const pct = Math.min(100,Math.round((g.current/g.target)*100));
    return `<tr>
      <td>${escapeHTML(g.name)}</td>
      <td>S/ ${fmt(g.target)}</td>
      <td>S/ ${fmt(g.current)}</td>
      <td>${pct}%</td>
      ${g.deadline?`<td>${formatDate(g.deadline)}</td>`:'<td>—</td>'}
    </tr>`;
  }).join('') || '<tr><td colspan="5" style="color:#999;text-align:center">Sin metas registradas</td></tr>';

  // All transactions table
  const txnRows = monthly
    .sort((a,b)=>new Date(a.date)-new Date(b.date))
    .map(t=>`<tr>
      <td>${formatDate(t.date)}</td>
      <td>${t.type==='income'?'Ingreso':'Egreso'}</td>
      <td>${escapeHTML(t.description)}</td>
      <td>${escapeHTML(t.category)}</td>
      <td class="${t.type==='income'?'positive':'negative'}">${t.type==='income'?'+':'−'} S/ ${fmt(t.amount)}</td>
    </tr>`).join('') || '<tr><td colspan="5" style="color:#999;text-align:center">Sin movimientos</td></tr>';

  const catBars = catEntries.map(([cat,val])=>`
    <div class="pdf-cat-bar">
      <span class="pdf-cat-name">${CATEGORY_ICONS[cat]||'📌'} ${escapeHTML(cat)}</span>
      <div class="pdf-cat-track"><div class="pdf-cat-fill" style="width:${Math.round((val/maxCat)*100)}%"></div></div>
      <span class="pdf-cat-val">S/ ${fmt(val)}</span>
    </div>`).join('') || '<p style="color:#999;font-size:0.85rem">Sin egresos este mes.</p>';

  document.getElementById('pdf-content').innerHTML = `
    <div class="pdf-header">
      <div class="pdf-logo-area">
        <h1>Appari</h1>
        <p>Tus finanzas, en tus manos y bajo tu control</p>
      </div>
      <div class="pdf-meta">
        <h2>Reporte Mensual</h2>
        <p>${capitalize(month)} ${year}</p>
        <p>Generado: ${new Date().toLocaleDateString('es-PE',{dateStyle:'long'})}</p>
      </div>
    </div>

    <div class="pdf-summary">
      <div class="pdf-summary-card income-card">
        <label>Total Ingresos</label>
        <span>S/ ${fmt(totalIn)}</span>
      </div>
      <div class="pdf-summary-card expense-card">
        <label>Total Egresos</label>
        <span>S/ ${fmt(totalEx)}</span>
      </div>
      <div class="pdf-summary-card">
        <label>Saldo Neto</label>
        <span style="color:${balance>=0?'#16a34a':'#dc2626'}">S/ ${fmt(balance)}</span>
      </div>
    </div>

    <div class="pdf-section-title">Egresos por Categoría</div>
    ${catBars}
    <br/>

    <div class="pdf-section-title">Todos los Movimientos del Mes</div>
    <table class="pdf-table">
      <thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Categoría</th><th>Monto</th></tr></thead>
      <tbody>${txnRows}</tbody>
    </table>

    <div class="pdf-section-title">Metas de Ahorro</div>
    <table class="pdf-table">
      <thead><tr><th>Meta</th><th>Objetivo</th><th>Ahorrado</th><th>Avance</th><th>Fecha límite</th></tr></thead>
      <tbody>${goalsHTML}</tbody>
    </table>

    <div class="pdf-footer">
      Reporte generado por Appari v${APP_VERSION} — Todos los datos son privados y se almacenan localmente en su dispositivo.
    </div>
  `;
  openModal('modal-pdf');
}

/* ────────────────────────────────────────────────────────────────
   11. MODAL MANAGEMENT
────────────────────────────────────────────────────────────────── */
function openModal(id) {
  const el = document.getElementById(id);
  el.hidden = false;
  el.querySelector('.modal-card').style.animation = 'none';
  requestAnimationFrame(() => {
    el.querySelector('.modal-card').style.animation = '';
  });
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
  document.body.style.overflow = '';
}

/* ────────────────────────────────────────────────────────────────
   12. TOAST
────────────────────────────────────────────────────────────────── */
let toastTimer = null;
function toast(msg, type='info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className   = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{ el.classList.remove('show'); }, 3000);
}

/* ────────────────────────────────────────────────────────────────
   13. UTILITIES
────────────────────────────────────────────────────────────────── */
function formatCurrency(n) { return `S/ ${fmt(n)}`; }
function fmt(n) { return (n||0).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function formatDate(iso) {
  if (!iso) return '';
  const [y,m,d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function todayISO() {
  const d=new Date(); return d.toISOString().split('T')[0];
}
function escapeHTML(s='') {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function capitalize(s) { return s.charAt(0).toUpperCase()+s.slice(1); }
function delay(ms) { return new Promise(r=>setTimeout(r,ms)); }
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href    = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(url); a.remove(); }, 1000);
}

/* ────────────────────────────────────────────────────────────────
   14. EVENT WIRING
────────────────────────────────────────────────────────────────── */
function bindEvents() {
  // PIN keypad
  document.querySelectorAll('.key[data-val]').forEach(btn => {
    btn.addEventListener('click', () => handlePinKey(btn.dataset.val));
  });
  document.getElementById('pin-del').addEventListener('click', handlePinDel);

  // Lock
  document.getElementById('btn-lock').addEventListener('click', lockApp);

  // Quick actions
  document.getElementById('btn-add-income').addEventListener('click', ()=>openMovementModal('income'));
  document.getElementById('btn-add-expense').addEventListener('click', ()=>openMovementModal('expense'));
  document.getElementById('btn-goals').addEventListener('click', ()=>openGoalsModal());
  document.getElementById('btn-goals-2').addEventListener('click', ()=>openGoalsModal());
  document.getElementById('btn-reports').addEventListener('click', generatePDF);
  document.getElementById('btn-pdf-report').addEventListener('click', generatePDF);
  document.getElementById('btn-export-csv').addEventListener('click', exportCSV);
  document.getElementById('btn-print-pdf').addEventListener('click', ()=>window.print());

  // Movement form — type tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', ()=>setMovementType(btn.dataset.type));
  });

  // Forms
  document.getElementById('form-movement').addEventListener('submit', handleMovementSubmit);
  document.getElementById('form-goal').addEventListener('submit', handleGoalSubmit);

  // Modal close buttons
  document.querySelectorAll('.modal-close[data-close]').forEach(btn => {
    btn.addEventListener('click', ()=>closeModal(btn.dataset.close));
  });

  // Overlay backdrop close
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeModal(overlay.id);
    });
  });

  // Keyboard support for PIN
  document.addEventListener('keydown', e => {
    if (!document.getElementById('screen-pin').classList.contains('active')) return;
    if (/^[0-9]$/.test(e.key)) handlePinKey(e.key);
    if (e.key==='Backspace') handlePinDel();
  });
}

function openGoalsModal() {
  document.getElementById('form-goal').reset();
  openModal('modal-goals');
  renderGoalsFull();
}

/* ────────────────────────────────────────────────────────────────
   15. SERVICE WORKER REGISTRATION
────────────────────────────────────────────────────────────────── */
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    // Inline SW via blob URL (single-file approach)
    const swCode = `
const CACHE = 'appari-v${APP_VERSION}';
const ASSETS = ['/', '/index.html', '/styles.css', '/app.js', '/manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS).catch(()=>{}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))
    ).then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(cached => {
      const netFetch = fetch(e.request)
        .then(res => {
          if (res && res.status===200) {
            const clone = res.clone();
            caches.open(CACHE).then(c=>c.put(e.request, clone));
          }
          return res;
        }).catch(()=>cached);
      return cached || netFetch;
    })
  );
});
    `;
    const blob    = new Blob([swCode], { type:'application/javascript' });
    const swURL   = URL.createObjectURL(blob);
    navigator.serviceWorker.register(swURL, { scope:'/' })
      .then(()=>console.log('[Appari] Service Worker registrado.'))
      .catch(err=>console.warn('[Appari] SW no disponible:', err));
  }
}

/* ────────────────────────────────────────────────────────────────
   16. BOOTSTRAP
────────────────────────────────────────────────────────────────── */
async function init() {
  try {
    state.db = await openDB();
    await loadPinState();
    bindEvents();
    showScreen('screen-pin');
    initPinScreen();
    registerServiceWorker();
    console.log(`%cAppari v${APP_VERSION} iniciado ✓`, 'color:#FF8C42;font-weight:700;font-size:14px');
  } catch (err) {
    console.error('[Appari] Error de inicio:', err);
  }
}

document.addEventListener('DOMContentLoaded', init);
