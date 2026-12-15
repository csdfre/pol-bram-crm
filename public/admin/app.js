function customerStatusGroupLabel(status) {
  return status === 'kiszallitasra_var' ? 'Kiszállításra vár' : (STATUS_LABELS[status] || status);
}

function customerStatusGroup(customer) {
  return customer.status_group || customer.status;
}

const STATUS_LABELS = {
  ajanlatra_var: 'Ajánlatra vár',
  ajanlat_kikuldve: 'Ajánlat kiküldve',
  ajanlat_elfogadva: 'Ajánlat elfogadva',
  elutasitva: 'Elutasítva',
  kolleganonek_kikuldve: 'Kolléganőnek kiküldve',
  megrendelolap_kikuldve: 'Megrendelőlap kiküldve',
  megrendelolap_elfogadva: 'Megrendelőlap elfogadva',
  elolegszamla_kikuldve: 'Előlegszámla kiküldve',
  telepitve: 'Telepítve',
  garancialis_problema: 'Garanciális probléma',
  kiszallitas_csak: 'Csak kiszállítás (nincs a rendszerben)',
};

async function api(path, opts) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts,
  });
  if (res.status === 401) { showLogin(); throw new Error('Nincs bejelentkezve'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Hiba történt');
  return data;
}

function showLogin() {
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('appScreen').style.display = 'none';
}
function showApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appScreen').style.display = 'block';
  loadCustomers();
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('loginUser').value;
  const password = document.getElementById('loginPass').value;
  const remember = document.getElementById('loginRemember').checked;
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password, remember }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Hiba történt a bejelentkezés közben.');
    document.getElementById('whoami').textContent = data.username;
    showApp();
  } catch (e) {
    errEl.textContent = e.message;
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  showLogin();
});

async function checkSession() {
  const data = await fetch('/api/auth/me').then(r => r.json());
  if (data.loggedIn) {
    document.getElementById('whoami').textContent = data.username;
    showApp();
  } else {
    showLogin();
  }
}

let allCustomers = [];
async function loadCustomers() {
  allCustomers = await api('/admin/customers');
  populateStatusFilter();
  filterCustomers();
}

function renderCustomerTable(rows) {
  const tbody = document.getElementById('customerTableBody');
  document.getElementById("awaitingDeliveryNumberHeader").hidden = !awaitingDeliveryView;
  document.getElementById("awaitingDeliveryDaysHeader").hidden = !awaitingDeliveryView;
  tbody.innerHTML = rows.map((r, index) => {
    const displayStatus = awaitingDeliveryView ? r.status : customerStatusGroup(r);
    return `
    <tr>
      ${awaitingDeliveryView ? `<td>${index + 1}.</td>` : ""}
      <td>${esc(r.name)} ${r.customer_edited_at ? `<span onclick="event.stopPropagation(); dismissEditedFlag(${r.id})" title="Kattints az eltüntetéshez" style="cursor:pointer;background:#F2B705;color:#20242A;font-size:0.68rem;font-weight:700;padding:2px 6px;border-radius:10px;margin-left:6px">MÓDOSÍTOTT ✕</span>` : ''} ${r.status_alert_at ? `<span onclick="event.stopPropagation(); dismissStatusAlert(${r.id})" title="${esc(r.status_alert_note||'')} — kattints az eltüntetéshez" style="cursor:pointer;background:#2F6B8F;color:#fff;font-size:0.68rem;font-weight:700;padding:2px 6px;border-radius:10px;margin-left:6px">🔔 ${esc(r.status_alert_note||'ÚJ ESEMÉNY')} ✕</span>` : ''}</td>
      <td>${esc(r.zip)} ${esc(r.city)}, ${esc(r.address)}</td>
      <td><a href="tel:${esc((r.phone||'').replace(/[^\d+]/g,''))}" onclick="event.stopPropagation()" style="color:#2F6B8F;text-decoration:none">${esc(r.phone)}</a></td>
      <td>${esc(r.email)}</td>
      <td>${new Date(r.created_at).toLocaleString('hu-HU')}</td>
      <td><span class="status-pill status-${displayStatus}">${customerStatusGroupLabel(displayStatus)}</span></td>
      ${awaitingDeliveryView ? `<td>${Number.isInteger(r.days_since_colleague_sent) ? r.days_since_colleague_sent + ' nap' : '–'}</td>` : ''}
      <td><button class="link-btn" onclick="openDetail(${r.id})">Megnyitás</button></td>
    </tr>
  `;
  }).join('') || `<tr><td colspan="${awaitingDeliveryView ? 9 : 7}" style="color:#7a828a;text-align:center">Nincs találat.</td></tr>`;
}

async function regenerateSketchInModal(){
  const box = document.getElementById('modalSketchBox');
  box.style.opacity = '0.5';
  try{
    const data = await api(`/admin/customers/${currentCustomer.id}/regenerate-sketch`, { method:'POST' });
    box.innerHTML = data.svg;
    currentCustomer.sketch_svg = data.svg;
    alert('A rajz sikeresen újragenerálva és elmentve.');
  } catch(e){ alert('Hiba: '+e.message); }
  box.style.opacity = '1';
}

async function dismissEditedFlag(id){
  await api('/admin/customers/'+id+'/dismiss-edited-flag', { method:'POST' });
  loadCustomers();
}

async function dismissStatusAlert(id){
  await api('/admin/customers/'+id+'/dismiss-status-alert', { method:'POST' });
  loadCustomers();
}

const awaitingDeliveryStatuses = new Set([
  'megrendelolap_elfogadva', 'megrendelolap_kikuldve', 'elolegszamla_kikuldve',
]);
let awaitingDeliveryView = false;

function awaitingDeliveryCustomers(rows) {
  const unique = new Map();
  for (const customer of rows) {
    if (awaitingDeliveryStatuses.has(customer.status) && customerStatusGroup(customer) !== 'telepitve') {
      unique.set(customer.id, customer);
    }
  }
  return [...unique.values()].sort((a, b) =>
    (b.days_since_colleague_sent ?? -1) - (a.days_since_colleague_sent ?? -1)
  );
}

function filterCustomers() {
  const q = document.getElementById('customerSearchInput').value.trim().toLowerCase();
  const status = document.getElementById('customerStatusFilter').value;
  let filtered = allCustomers;
  if (awaitingDeliveryView) filtered = awaitingDeliveryCustomers(filtered);
  else if (status) filtered = filtered.filter(r => customerStatusGroup(r) === status);
  if (q) {
    filtered = filtered.filter(r =>
      (r.name || '').toLowerCase().includes(q) ||
      (r.email || '').toLowerCase().includes(q) ||
      (r.phone || '').toLowerCase().includes(q)
    );
  }
  renderCustomerTable(filtered);
}

function populateStatusFilter() {
  const select = document.getElementById('customerStatusFilter');
  const previousValue = select.value;
  const statusesPresent = [...new Set(allCustomers.map(customerStatusGroup))];
  select.innerHTML = '<option value="">Összes státusz</option>' +
    statusesPresent.map(s => {
      const count = allCustomers.filter(c => customerStatusGroup(c) === s).length;
      return `<option value="${s}">${customerStatusGroupLabel(s)} (${count})</option>`;
    }).join('');
  if (statusesPresent.includes(previousValue)) select.value = previousValue;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

let currentCustomer = null;

async function openDetail(id) {
  currentCustomer = await api('/admin/customers/' + id);
  renderModal();
  document.getElementById('detailModal').style.display = 'flex';
}
document.getElementById('closeModalBtn').addEventListener('click', () => {
  document.getElementById('detailModal').style.display = 'none';
  loadCustomers();
});

// Ha az "Adatok szerkesztése" oldal egy külön ablakban/fülben nyitva van, és ott mentés történik
// (ár vagy tételek módosítása), az odaátnyitott oldal ezt a függvényt hívja meg ezen az (opener) ablakon,
// hogy a jelenleg nyitott ügyfél-adatlap modal is azonnal frissüljön, ne kelljen kézzel újranyitni.
async function refreshOpenCustomerDetail(){
  if(!currentCustomer || document.getElementById('detailModal').style.display === 'none') return;
  try{
    currentCustomer = await api('/admin/customers/' + currentCustomer.id);
    renderModal();
  } catch(e){ /* csendben elnyeljük, ha időközben törlődött vagy egyéb hiba van */ }
}

function renderModal() {
  const c = currentCustomer;
  const quote = c.price_breakdown;
  const html = `
    <h2 style="font-family:'Oswald',sans-serif;text-transform:uppercase;margin-bottom:4px">${esc(c.name) || 'Névtelen ügyfél'}</h2>
    <div class="status-pill status-${c.status}">${STATUS_LABELS[c.status] || c.status}</div>
    <p style="font-size:0.8rem;color:var(--graphite-soft);margin-top:6px">Választott típus: <strong>${esc(c.garage_type_used || 'Egyedi összeállítás')}</strong></p>

    <div class="field-row" style="margin-top:16px">
      <div><label>Név</label><input id="f_name" value="${esc(c.name)}"></div>
      <div><label>Telefon</label><input id="f_phone" value="${esc(c.phone)}"></div>
      <div><label>E-mail</label><input id="f_email" value="${esc(c.email)}"></div>
      <div><label>Irányítószám</label><input id="f_zip" value="${esc(c.zip)}"></div>
      <div><label>Város</label><input id="f_city" value="${esc(c.city)}"></div>
      <div><label>Cím</label><input id="f_address" value="${esc(c.address)}"></div>
    </div>
    <div style="margin-top:10px;background:#fff7e0;border:1px solid #F2B705;border-radius:6px;padding:10px 12px">
      <label style="display:block;font-size:0.78rem;color:var(--graphite-soft);margin-bottom:4px">Telepítésre alkalmas időpont (az ügyfél saját elérhetősége, amit ő jelzett)</label>
      <input type="date" id="f_install_availability" value="${esc(c.install_availability_date)}" style="max-width:200px">
      <div style="font-size:0.72rem;color:var(--graphite-soft);margin-top:4px">Ezt az ügyfél maga adta meg a tervező oldalon, az ajánlatkéréskor — itt szükség esetén felülírható/szerkeszthető. A ténylegesen beütemezett kiszállítási dátumot a Kiszállítás fülön lehet beállítani.</div>
    </div>
    ${c.form_data && c.form_data.truckParkingDistance ? `<p style="background:#fff7e0;border:1px solid #f2b705;padding:8px 12px;border-radius:4px;font-size:0.85rem"><strong>Teherautó-parkolás a telepítés helyszínén:</strong> ${esc(c.form_data.truckParkingDistance)}</p>` : ''}
    <label style="display:flex;justify-content:space-between;align-items:center">
      <span>Összefoglaló / garázs adatai (szabadon szerkeszthető)</span>
      <button type="button" onclick="regenerateSummary()" style="font-size:0.75rem;padding:4px 10px;background:#fafbfb;border:1px solid var(--line)">🔄 Frissítés a jelenlegi adatokból</button>
    </label>
    <textarea id="f_summary" style="width:100%;min-height:160px;font-family:'IBM Plex Mono',monospace;font-size:0.78rem;padding:8px;border:1px solid var(--line);border-radius:4px">${esc(c.summary_text)}</textarea>

    <div class="sketch-box" id="modalSketchBox">${c.sketch_svg || ''}</div>
    <div style="text-align:center;margin:6px 0 12px">
      <button class="btn-secondary" onclick="regenerateSketchInModal()" style="font-size:0.78rem;padding:6px 12px">💾 Rajz újragenerálása és mentése (ha elromlott)</button>
    </div>

    <div class="btn-row">
      <button class="btn-secondary" onclick="saveCustomer()">Mentés</button>
    </div>

    <hr>
    <h3>Árszámítás</h3>
    <div class="btn-row">
      <button class="btn-main" onclick="calculateQuote()">Ár kiszámítása</button>
      <button class="btn-secondary" onclick="editOrderData()">Adatok szerkesztése (mint a kolléganőnek)</button>
    </div>
    <div id="quoteBox">
      ${quote ? renderQuoteTable(quote) : '<p style="color:#7a828a;font-size:0.85rem">Még nincs kiszámolva.</p>'}
    </div>

    <div style="margin-top:12px;padding:12px;border:1px dashed var(--line);border-radius:6px">
      <label style="display:block;font-size:0.78rem;color:var(--graphite-soft);margin-bottom:6px">
        Ha ennél a konkrét megrendelésnél rosszul számol valamit a séma, itt is feltöltheted a helyes kalkulátor Excel-t —
        ez a teljes árazást (mindenkinél) frissíti, és ennek a megrendelésnek az árát is azonnal újraszámolja.
      </label>
      <input type="file" id="orderPricingExcelFile" accept=".xlsx,.xlsm,.xls">
      <button class="btn-secondary" onclick="uploadOrderPricingExcel()">Feltöltés és elemzés</button>
      <div id="orderPricingPreview"></div>
    </div>

    <hr>
    <h3>Folyamat</h3>
    <div class="btn-row">
      <button class="btn-main" onclick="sendOffer()">Ajánlat kiküldése</button>
      <button class="btn-secondary" onclick="sendReminder()">Emlékeztető küldése</button>
      <button class="btn-secondary" onclick="sendOrderFormColleague()">Link küldése a kolléganőnek (jóváhagyásra)</button>
      <a class="btn-secondary" href="/api/admin/customers/${c.id}/colleague-report.xlsx" target="_blank" style="text-decoration:none;display:inline-block">Kolléganő-Excel letöltése</a>
      <button class="btn-secondary" onclick="sendOrderFormCustomer()">Megrendelőlap kézi (újra)küldése ügyfélnek</button>
    </div>
    ${c.reminder_sent_at ? `<p style="font-size:0.8rem;color:#7a828a">Emlékeztető kiküldve: ${new Date(c.reminder_sent_at).toLocaleString('hu-HU')}</p>` : ''}

    <div class="field-row" style="margin-top:10px">
      <div>
        <label>Előlegszámla PDF feltöltése</label>
        <input type="file" id="invoiceFile" accept="application/pdf">
        <button class="btn-secondary" style="margin-top:6px" onclick="uploadInvoice()">Feltöltés</button>
        ${c.invoice_file ? `<div style="font-size:0.78rem;margin-top:4px">Feltöltve: <a href="${c.invoice_file}" target="_blank">${c.invoice_file.split('/').pop()}</a></div>` : ''}
      </div>
      <div style="align-self:end">
        <button class="btn-main" onclick="sendInvoice()">Előlegszámla kiküldése</button>
      </div>
    </div>

    <div class="btn-row">
      <button class="btn-main" onclick="markInstalled()">Garázs telepítve</button>
      <select class="status-select" id="manualStatus" onchange="setStatusManually()">
        <option value="">— Kézi státuszváltás —</option>
        ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
      </select>
    </div>

    ${c.status === 'garancialis_problema' ? `
    <div class="complaint-box">
      <h3 style="margin-top:0;color:var(--danger)">Reklamáció</h3>
      <p>${esc(c.complaint_text)}</p>
      <div>${(c.complaint_files || []).map(f => `<img src="${f}">`).join('')}</div>
    </div>` : ''}
    ${c.satisfaction_rating ? `<p style="margin-top:14px">Elégedettségi értékelés: <strong>${c.satisfaction_rating} / 5 ⭐</strong></p>` : ''}
    ${c.colleague_approved ? `<p style="margin-top:10px;color:var(--accept)">✓ A kolléganő jóváhagyta a megrendelőlapot.</p>` : ''}
    ${c.modify_request_text ? `<div class="complaint-box" style="border-color:#454C54;background:#f4f5f6"><h3 style="margin-top:0;color:#454C54">Ügyfél módosítást kért (${new Date(c.modify_request_at).toLocaleString('hu-HU')})</h3><p>${esc(c.modify_request_text)}</p></div>` : ''}
    ${c.customer_edit_note ? `<div class="complaint-box" style="border-color:#F2B705;background:#fffdf5"><h3 style="margin-top:0;color:#8a5a03">Ügyfél megjegyzése a módosításhoz</h3><p>${esc(c.customer_edit_note)}</p></div>` : ''}
    ${c.recalculated_price_huf ? `<div class="complaint-box" style="border-color:#b23a3a;background:#fff5f5"><h3 style="margin-top:0;color:#b23a3a">⚠️ Az ár kézzel van beállítva — az ügyfél módosított</h3><p>A jelenlegi (kézzel beállított) ár: <strong>${Number(c.price_huf).toLocaleString('hu-HU')} Ft</strong>. A módosítás után a képlet szerint most <strong>${Number(c.recalculated_price_huf).toLocaleString('hu-HU')} Ft</strong> lenne. Ellenőrizd, és ha szükséges, állítsd be újra az árat lent.</p></div>` : ''}
    ${c.reject_reason ? `<div class="complaint-box" style="border-color:#8a8a8a;background:#f0f0f0"><h3 style="margin-top:0;color:#555">Ügyfél elutasította az ajánlatot (${new Date(c.reject_at).toLocaleString('hu-HU')})</h3><p>${esc(c.reject_reason)}</p></div>` : ''}

    <hr>
    <h3>Email levelezés</h3>
    <div class="btn-row">
      <button class="btn-secondary" onclick="loadEmailThread()">Levelezés betöltése</button>
    </div>
    <div id="emailThreadBox"></div>
    <div style="margin-top:14px">
      <label style="display:block;font-size:0.78rem;color:var(--graphite-soft);margin-bottom:4px">Válasz tárgya</label>
      <input type="text" id="replySubject" value="Re: Pol-Bram" style="width:100%;padding:8px;border:1px solid var(--line);border-radius:4px;margin-bottom:8px">
      <label style="display:block;font-size:0.78rem;color:var(--graphite-soft);margin-bottom:4px">Válasz szövege</label>
      <textarea id="replyMessage" style="width:100%;min-height:100px;padding:8px;border:1px solid var(--line);border-radius:4px"></textarea>
      <button class="btn-main" style="margin-top:8px" onclick="sendReplyEmail()">Válasz küldése</button>
      <div id="replyStatus" style="margin-top:6px;font-size:0.85rem"></div>
    </div>

    <hr>
    <h3>Történet</h3>
    <div id="historyBox">Betöltés...</div>

    <hr>
    <button class="btn-ghost" style="border-color:#b23a3a;color:#b23a3a" onclick="deleteCustomer()">Ügyfél / igény törlése</button>
  `;
  document.getElementById('modalContent').innerHTML = html;
  loadHistory();
}

async function loadHistory(){
  const box = document.getElementById('historyBox');
  try {
    const rows = await api(`/admin/customers/${currentCustomer.id}/history`);
    if(!rows.length){ box.innerHTML = '<p style="color:#7a828a;font-size:0.85rem">Nincs még rögzített esemény.</p>'; return; }
    box.innerHTML = `<ul style="list-style:none;padding:0;margin:0">` + rows.map(r => `
      <li style="border-left:3px solid var(--signal);padding:6px 12px;margin-bottom:6px;background:#fafbfb;border-radius:0 4px 4px 0">
        <div style="font-size:0.78rem;color:#7a828a">${new Date(r.changed_at).toLocaleString('hu-HU')}</div>
        <div style="font-size:0.88rem">${esc(r.note || STATUS_LABELS[r.status] || r.status)}</div>
      </li>
    `).join('') + `</ul>`;
  } catch(e){
    box.innerHTML = `<p style="color:#b23a3a;font-size:0.85rem">Hiba: ${esc(e.message)}</p>`;
  }
}

async function deleteCustomer(){
  if(!confirm(`Biztosan törlöd "${currentCustomer.name}" igényét? Ez nem vonható vissza, minden adata (rajz, levelezés-hivatkozás, előzmény) elvész.`)) return;
  await api(`/admin/customers/${currentCustomer.id}`, { method: 'DELETE' });
  document.getElementById('detailModal').style.display = 'none';
  loadCustomers();
}

async function loadEmailThread(){
  const box = document.getElementById('emailThreadBox');
  box.innerHTML = '<p style="color:#7a828a;font-size:0.85rem">Betöltés...</p>';
  try {
    const messages = await api(`/admin/customers/${currentCustomer.id}/emails`);
    if(!messages.length){
      box.innerHTML = '<p style="color:#7a828a;font-size:0.85rem">Nincs még levelezés ezzel az email-címmel.</p>';
      return;
    }
    box.innerHTML = messages.map(m => `
      <div style="border:1px solid var(--line);border-radius:6px;padding:10px 12px;margin-bottom:8px;background:${m.direction==='sent'?'#fafbfb':'#fff7e0'}">
        <div style="font-size:0.72rem;color:#7a828a;margin-bottom:4px">
          <strong>${m.direction==='sent' ? 'Mi küldtük' : 'Ügyféltől érkezett'}</strong> — ${new Date(m.date).toLocaleString('hu-HU')} — ${esc(m.subject)}
        </div>
        <div style="font-size:0.85rem;white-space:pre-wrap;max-height:150px;overflow:auto">${esc(m.text).slice(0,1500)}</div>
      </div>
    `).join('');
  } catch(e){
    box.innerHTML = `<p style="color:#b23a3a;font-size:0.85rem">Hiba: ${esc(e.message)}</p>`;
  }
}

async function sendReplyEmail(){
  const subject = document.getElementById('replySubject').value;
  const message = document.getElementById('replyMessage').value;
  if(!message.trim()) return alert('Írj be egy üzenetet.');
  const statusEl = document.getElementById('replyStatus');
  statusEl.textContent = 'Küldés...';
  try {
    await api(`/admin/customers/${currentCustomer.id}/reply-email`, { method:'POST', body: JSON.stringify({ subject, message }) });
    statusEl.textContent = 'Elküldve.';
    statusEl.style.color = 'var(--accept)';
    document.getElementById('replyMessage').value = '';
    loadEmailThread();
  } catch(e){
    statusEl.textContent = 'Hiba: '+e.message;
    statusEl.style.color = '#b23a3a';
  }
}

function renderQuoteTable(quote) {
  return `<div class="price-box">
    <div style="display:flex;align-items:center;justify-content:center;gap:8px">
      <input type="number" id="editablePriceInput" value="${quote.displayTotal}" style="width:200px;font-size:1.3rem;font-weight:700;text-align:center;padding:6px 10px;border:1px solid var(--line);border-radius:4px">
      <span style="font-size:1rem">Ft</span>
    </div>
    <div style="font-size:0.85rem;color:#7a828a;text-transform:uppercase;letter-spacing:.03em;margin-top:4px">${quote.displayLabel}${quote.vatRequested ? ' — áfás számla igénye alapján' : ' — nincs áfás számla igénye'}</div>
    <button onclick="saveEditablePrice()" style="margin-top:10px;font-size:0.8rem">Ár mentése (nem küld emailt)</button>
    <div id="priceSaveStatus" style="margin-top:6px;font-size:0.8rem"></div>
  </div>`;
}

async function saveEditablePrice(){
  const total = parseFloat(document.getElementById('editablePriceInput').value) || 0;
  const statusEl = document.getElementById('priceSaveStatus');
  try{
    await api(`/admin/customers/${currentCustomer.id}/update-price`, { method:'POST', body: JSON.stringify({ total }) });
    statusEl.textContent = 'Elmentve.';
    statusEl.style.color = 'var(--accept)';
    if(currentCustomer.price_breakdown) currentCustomer.price_breakdown.displayTotal = total;
  } catch(e){
    statusEl.textContent = 'Hiba: '+e.message;
    statusEl.style.color = '#b23a3a';
  }
}

async function regenerateSummary() {
  try {
    const data = await api(`/admin/customers/${currentCustomer.id}/regenerate-summary`);
    document.getElementById('f_summary').value = data.summaryText;
    alert('Az összefoglaló frissítve a jelenlegi adatokból — ellenőrizd, majd mentsd a "Mentés" gombbal, ha jónak találod.');
  } catch (e) { alert(e.message); }
}

async function saveCustomer() {
  const body = {
    name: document.getElementById('f_name').value,
    phone: document.getElementById('f_phone').value,
    email: document.getElementById('f_email').value,
    zip: document.getElementById('f_zip').value,
    city: document.getElementById('f_city').value,
    address: document.getElementById('f_address').value,
    installAvailabilityDate: document.getElementById('f_install_availability').value,
    formData: currentCustomer.form_data,
    summaryText: document.getElementById('f_summary').value,
    sketchSvg: currentCustomer.sketch_svg,
  };
  await api('/admin/customers/' + currentCustomer.id, { method: 'PUT', body: JSON.stringify(body) });
  alert('Mentve.');
}

async function calculateQuote() {
  try {
    const quote = await api(`/admin/customers/${currentCustomer.id}/calculate`, { method: 'POST' });
    currentCustomer.price_breakdown = quote;
    document.getElementById('quoteBox').innerHTML = renderQuoteTable(quote);
  } catch (e) { alert(e.message); }
}

function editOrderData(){
  window.open('/api/admin/customers/'+currentCustomer.id+'/editor', '_blank');
}

let lastOrderParsedPricing = null;
let lastOrderParsedFilename = null;
async function uploadOrderPricingExcel(){
  const fileInput = document.getElementById('orderPricingExcelFile');
  if(!fileInput.files[0]) return alert('Válasszon fájlt.');
  const form = new FormData();
  form.append('file', fileInput.files[0]);
  const res = await fetch('/api/admin/pricing/upload-excel', { method:'POST', body: form });
  const data = await res.json();
  if(!res.ok) return alert('Hiba: '+data.error);
  lastOrderParsedPricing = data.parsed;
  lastOrderParsedFilename = data.filename;
  const p = data.parsed;
  document.getElementById('orderPricingPreview').innerHTML = `
    <p style="font-size:0.8rem;margin-top:8px">Megtalált tételek: ${p.foundKeys.length} db — Nem talált: ${p.missingKeys.length ? esc(p.missingKeys.join(', ')) : 'nincs'}</p>
    <button class="btn-main" onclick="applyOrderPricingExcel()">Jóváhagyás — teljes árazás frissítése + ennek a rendelésnek az újraszámolása</button>
  `;
}
async function applyOrderPricingExcel(){
  const p = lastOrderParsedPricing;
  await api('/admin/pricing/apply', { method:'POST', body: JSON.stringify({ basePriceTable: p.basePriceTable, addon: p.addon, filename: lastOrderParsedFilename }) });
  await calculateQuote();
  document.getElementById('orderPricingPreview').innerHTML = '<p style="color:var(--accept);font-size:0.85rem">Árazás frissítve, ez a megrendelés is újraszámolva.</p>';
}

async function sendOffer() {
  if (!confirm('Biztosan kiküldi az ajánlatot az ügyfélnek?')) return;
  try {
    await api(`/admin/customers/${currentCustomer.id}/send-offer`, { method: 'POST' });
    alert('Ajánlat kiküldve.');
    openDetail(currentCustomer.id);
  } catch (e) { alert(e.message); }
}

async function sendReminder() {
  if (!confirm('Biztosan kiküld egy emlékeztetőt az ügyfélnek, hogy reagáljon az ajánlatra?')) return;
  try {
    await api(`/admin/customers/${currentCustomer.id}/send-reminder`, { method: 'POST' });
    alert('Emlékeztető kiküldve.');
    openDetail(currentCustomer.id);
  } catch (e) { alert(e.message); }
}

async function sendOrderFormColleague() {
  try {
    await api(`/admin/customers/${currentCustomer.id}/send-order-form-colleague`, { method: 'POST' });
    alert('Megrendelőlap (PL) kiküldve a kolléganőnek.');
  } catch (e) { alert(e.message); }
}

async function resendAllColleagueReports() {
  if (!confirm('Ez újraküldi az emailt (a javított, A4-re illeszkedő Excel-melléklettel) MINDEN ügyfélnek, akinek korábban már kiküldtük a kolléganő-linket. Biztosan folytatod?')) return;
  try {
    const data = await api('/admin/customers/resend-colleague-reports', { method: 'POST' });
    let msg = `Kész: ${data.sent} / ${data.total} sikeresen újraküldve.`;
    if (data.failed.length) msg += `\n\nHibás (nem ment ki): ${data.failed.map(f => `#${f.id} ${f.name}`).join(', ')}`;
    alert(msg);
  } catch (e) { alert(e.message); }
}

async function sendOrderFormCustomer() {
  if (!confirm('Biztosan kiküldi a végleges megrendelőlapot az ügyfélnek?')) return;
  try {
    await api(`/admin/customers/${currentCustomer.id}/send-order-form-customer`, { method: 'POST' });
    alert('Megrendelőlap (HU) kiküldve az ügyfélnek.');
    openDetail(currentCustomer.id);
  } catch (e) { alert(e.message); }
}

async function uploadInvoice() {
  const fileInput = document.getElementById('invoiceFile');
  if (!fileInput.files[0]) return alert('Válasszon fájlt.');
  const form = new FormData();
  form.append('invoice', fileInput.files[0]);
  const res = await fetch(`/api/admin/customers/${currentCustomer.id}/upload-invoice`, { method: 'POST', body: form });
  if (!res.ok) return alert('Hiba a feltöltés közben.');
  alert('Feltöltve.');
  openDetail(currentCustomer.id);
}

async function sendInvoice() {
  try {
    await api(`/admin/customers/${currentCustomer.id}/send-invoice`, { method: 'POST' });
    alert('Előlegszámla kiküldve.');
    openDetail(currentCustomer.id);
  } catch (e) { alert(e.message); }
}

async function markInstalled() {
  if (!confirm('Megerősíted, hogy a garázs telepítve lett? Ez e-mailt küld az ügyfélnek.')) return;
  try {
    await api(`/admin/customers/${currentCustomer.id}/mark-installed`, { method: 'POST' });
    alert('Jelezve, e-mail kiküldve.');
    openDetail(currentCustomer.id);
  } catch (e) { alert(e.message); }
}

async function setStatusManually() {
  const status = document.getElementById('manualStatus').value;
  if (!status) return;
  await api(`/admin/customers/${currentCustomer.id}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
  openDetail(currentCustomer.id);
}

function switchTab(tab){
  ['Customers','Types','Emails','Pricing','Stats','Deliveries','AwaitingDelivery'].forEach(t=>{
    document.getElementById('tab'+t).classList.toggle('active', tab===t.toLowerCase());
  });
  awaitingDeliveryView = tab === 'awaitingdelivery';
  const showCustomers = tab === 'customers' || awaitingDeliveryView;
  document.getElementById('customersView').style.display = showCustomers ? 'block' : 'none';
  document.getElementById('customerStatusFilter').hidden = awaitingDeliveryView;
  document.getElementById('awaitingDeliveryHeading').hidden = !awaitingDeliveryView;
  if (showCustomers) {
    filterCustomers();
    loadCustomers().catch(err => console.error(err));
  }
  document.getElementById('typesView').style.display = tab==='types' ? 'block' : 'none';
  document.getElementById('emailsView').style.display = tab==='emails' ? 'block' : 'none';
  document.getElementById('pricingView').style.display = tab==='pricing' ? 'block' : 'none';
  document.getElementById('statsView').style.display = tab==='stats' ? 'block' : 'none';
  document.getElementById('deliveriesView').style.display = tab==='deliveries' ? 'block' : 'none';
  if(tab==='types') loadGarageTypes();
  if(tab==='emails') loadEmailTemplates();
  if(tab==='pricing') loadPricingConfig();
  if(tab==='stats') loadStats();
  if(tab==='deliveries') {
    loadDeliveries({ resetDate: true });
    loadAwaitingDeliveryMap();
  }
}

async function loadGarageTypes(){
  const rows = await api('/admin/garage-types');
  const grid = document.getElementById('typesGrid');
  grid.innerHTML = rows.map(t => `
    <div class="type-card">
      <div class="type-thumb">
        ${t.image_path ? `<img src="${t.image_path}" alt="${esc(t.name)}">` : `<span class="no-image">Nincs kép</span>`}
      </div>
      <div class="type-body">
        <h4>${esc(t.name)}</h4>
        <div class="type-actions">
          <a class="btn-secondary" href="type-editor.html?id=${t.id}" style="text-decoration:none;display:inline-block">Szerkesztés</a>
          <button class="btn-ghost" style="border-color:#b23a3a;color:#b23a3a" onclick="deleteGarageType(${t.id})">Törlés</button>
        </div>
      </div>
    </div>
  `).join('') || '<p style="color:#7a828a">Még nincs mentett típusgarázs.</p>';
}

async function deleteGarageType(id){
  if(!confirm('Biztosan törli ezt a típusgarázst?')) return;
  await api('/admin/garage-types/'+id, { method: 'DELETE' });
  loadGarageTypes();
}

// --- Email sablonok ---
let currentTemplateKey = null;
async function loadEmailTemplates(){
  const rows = await api('/admin/email-templates');
  const box = document.getElementById('emailTemplateList');
  box.innerHTML = `<table id="customerTable"><thead><tr><th>Sablon</th><th>Tárgy</th><th>Utolsó módosítás</th><th></th></tr></thead><tbody>
    ${rows.map(t=>`<tr>
      <td>${esc(t.label)}</td>
      <td>${esc(t.subject)}</td>
      <td>${new Date(t.updated_at).toLocaleString('hu-HU')}</td>
      <td><button class="link-btn" onclick="editEmailTemplate('${t.key}')">Szerkesztés</button></td>
    </tr>`).join('')}
  </tbody></table>`;
}
async function editEmailTemplate(key){
  const t = await api('/admin/email-templates/'+key);
  currentTemplateKey = key;
  document.getElementById('emailSubjectInput').value = t.subject;
  document.getElementById('emailBodyInput').value = t.html_body;
  document.getElementById('emailTemplateEditor').style.display = 'block';
}
async function saveEmailTemplate(){
  const subject = document.getElementById('emailSubjectInput').value;
  const html_body = document.getElementById('emailBodyInput').value;
  await api('/admin/email-templates/'+currentTemplateKey, { method:'PUT', body: JSON.stringify({ subject, html_body }) });
  alert('Sablon elmentve.');
  document.getElementById('emailTemplateEditor').style.display = 'none';
  loadEmailTemplates();
}

async function resetEmailTemplate(){
  if(!confirm('Biztosan visszaállítod ezt a sablont a legújabb alapértelmezett verzióra? A jelenlegi egyedi módosítások elvesznek.')) return;
  const data = await api('/admin/email-templates/'+currentTemplateKey+'/reset', { method:'POST' });
  document.getElementById('emailSubjectInput').value = data.subject;
  document.getElementById('emailBodyInput').value = data.html_body;
  alert('Visszaállítva az alapértelmezett (legújabb) verzióra. Ne felejtsd el újra megnyitni és ellenőrizni.');
  loadEmailTemplates();
}

// --- Árazás ---
async function loadPricingConfig(){
  const data = await api('/admin/pricing/current');
  document.getElementById('discountPercentInput').value = data.discountPercent;
  const box = document.getElementById('pricingPreview');
  const hasOverride = data.basePriceTable || data.addon;
  box.innerHTML = hasOverride
    ? `<div class="preset-panel" style="background:#fff;padding:16px;border-radius:6px">
        <strong>Jelenleg érvényben lévő felülírás</strong> ${data.basePriceTable && data.basePriceTable._meta ? '(forrás: '+esc(data.basePriceTable._meta.source||'')+', '+new Date(data.basePriceTable._meta.updated_at).toLocaleString('hu-HU')+')' : ''}
        <pre style="font-size:0.75rem;background:#fafbfb;padding:10px;border-radius:4px;max-height:300px;overflow:auto">${esc(JSON.stringify(data, null, 2))}</pre>
      </div>`
    : `<p style="color:#7a828a">Jelenleg a beépített alapértékek vannak használatban, nincs feltöltött felülírás.</p>`;
}
async function saveDiscountPercent(){
  const val = document.getElementById('discountPercentInput').value;
  await api('/admin/pricing/discount', { method:'POST', body: JSON.stringify({ percent: val }) });
  document.getElementById('discountStatus').textContent = 'Mentve.';
  loadPricingConfig();
}
async function uploadPricingExcel(){
  const fileInput = document.getElementById('pricingExcelFile');
  if(!fileInput.files[0]) return alert('Válasszon fájlt.');
  const form = new FormData();
  form.append('file', fileInput.files[0]);
  const res = await fetch('/api/admin/pricing/upload-excel', { method:'POST', body: form });
  const data = await res.json();
  if(!res.ok) return alert('Hiba: '+data.error);
  renderPricingReview(data);
}
let lastParsedPricing = null;
let lastParsedFilename = null;
function renderPricingReview(data){
  lastParsedPricing = data.parsed;
  lastParsedFilename = data.filename;
  const p = data.parsed;
  const box = document.getElementById('pricingPreview');
  box.innerHTML = `
    <div class="preset-panel" style="background:#fff;padding:16px;border-radius:6px">
      <h3>Elemzés eredménye: ${esc(data.filename)}</h3>
      <p class="hint">Ellenőrizd az alábbi kiolvasott értékeket, mielőtt jóváhagyod! Amit a rendszer nem talált meg, azt a "Nem talált tételek" lista mutatja — ott a régi/alapérték marad érvényben.</p>
      <p><strong>Megtalált tételek:</strong> ${p.foundKeys.length} db</p>
      <p><strong>Nem talált tételek:</strong> ${p.missingKeys.length ? p.missingKeys.map(esc).join(', ') : 'nincs'}</p>
      <pre style="font-size:0.75rem;background:#fafbfb;padding:10px;border-radius:4px;max-height:300px;overflow:auto">${esc(JSON.stringify(p, null, 2))}</pre>
      <div class="btn-row">
        <button class="btn-main" onclick="applyPricingConfig()">Jóváhagyás és mentés</button>
      </div>
    </div>`;
}
async function applyPricingConfig(){
  const p = lastParsedPricing;
  await api('/admin/pricing/apply', { method:'POST', body: JSON.stringify({ basePriceTable: p.basePriceTable, addon: p.addon, filename: lastParsedFilename }) });
  alert('Árazás frissítve.');
  loadPricingConfig();
}
async function resetPricingConfig(){
  if(!confirm('Biztosan visszaállítod az alapértelmezett árakat?')) return;
  await api('/admin/pricing/reset', { method:'POST' });
  loadPricingConfig();
}

// --- Statisztika ---
function currentStatsRange(){
  const month = document.getElementById('statsMonth').value;
  if(month){
    const [y,m] = month.split('-').map(Number);
    const from = `${y}-${String(m).padStart(2,'0')}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const to = `${y}-${String(m).padStart(2,'0')}-${String(lastDay).padStart(2,'0')}`;
    return { from, to };
  }
  let from = document.getElementById('statsFrom').value || '1970-01-01';
  let to = document.getElementById('statsTo').value || '2999-12-31';
  // Ha valaki fordítva adta meg a két dátumot (Eddig korábbi, mint Ettől), felcseréljük — enélkül
  // egy fordított tartomány csendben nulla találatot adna, ami könnyen "nem működik"-ként hatna.
  if (from > to) { const tmp = from; from = to; to = tmp; }
  return { from, to };
}

async function loadStats(){
  const { from, to } = currentStatsRange();
  loadSettlement(from, to);
  const data = await api(`/admin/stats/summary?from=${from}&to=${to}`);
  const box = document.getElementById('statsSummary');
  const statOptions = Object.entries(STATUS_LABELS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');

  box.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-bottom:20px">
      ${statCard('Kiküldött ajánlatok', data.offersSent)}
      ${statCard('Megrendelt ajánlatok', data.ordered)}
      ${statCard('Elutasított ajánlatok', data.rejected)}
      ${statCard('Válasz nélküli ajánlatok', data.noResponse)}
      ${statCard('Átlag megrendelési érték (nettó)', data.avgOrderValueNet.toLocaleString('hu-HU')+' Ft')}
    </div>

    <div class="preset-panel" style="background:#fff;padding:20px;border-radius:6px;margin-bottom:20px">
      <h3>Típusgarázsok / egyedi összeállítások megoszlása</h3>
      <table id="customerTable"><thead><tr><th>Típus</th><th>Darabszám</th></tr></thead><tbody>
        ${data.typeBreakdown.map(t=>`<tr><td>${esc(t.type_name)}</td><td>${t.c}</td></tr>`).join('')}
      </tbody></table>
    </div>

    <div class="preset-panel" style="background:#fff;padding:20px;border-radius:6px">
      <h3>Ügyfelek lekérdezése státusz szerint</h3>
      <div style="display:flex;gap:10px;align-items:end">
        <select id="statsStatusSelect" class="status-select">${statOptions}</select>
        <button class="btn-secondary" onclick="loadStatsByStatus()">Lekérdezés</button>
      </div>
    </div>
  `;
}

let settlementRequest = 0;
async function loadSettlement(from, to) {
  const request = ++settlementRequest;
  const box = document.getElementById('settlementResult');
  if (from === '1970-01-01' && to === '2999-12-31') {
    box.textContent = 'Válassz hónapot vagy adj meg egy napot vagy dátumtartományt.';
    return;
  }
  if (from === '1970-01-01') from = to;
  if (to === '2999-12-31') to = from;
  box.textContent = 'Elszámolás betöltése…';
  try {
    const data = await api('/admin/stats/settlement?' + new URLSearchParams({ from, to }));
    if (request !== settlementRequest) return;
    const ft = amount => amount.toLocaleString('hu-HU') + ' Ft';
    const rows = data.rows.map(row => `<tr><td>${esc(row.date)}</td><td>${esc(row.name)}</td><td>${row.netHuf === null ? 'Nincs nettó érték' : ft(row.netHuf)}</td></tr>`).join('');
    box.innerHTML = `
      <p>${esc(from)} – ${esc(to)} · ${data.rows.length} telepítés</p>
      <table class="customer-table"><thead><tr><th>Telepítés napja</th><th>Ügyfél</th><th>Nettó érték</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="3">Ebben az időszakban nincs rögzített telepítés.</td></tr>'}</tbody>
      </table>
      <p><strong>Nettó bevétel: ${ft(data.totalNet)}</strong></p>
      <p>7% × ${ft(data.baseAtSeven)} = ${ft(data.commissionAtSeven)}<br>
         5% × ${ft(data.baseAtFive)} = ${ft(data.commissionAtFive)}</p>
      <p><strong>Elszámolás összesen: ${ft(data.totalCommission)}</strong></p>
      ${data.unknownNetCount ? `<p>${data.unknownNetCount} rendelés nettó értéke hiányzik az összegzésből.</p>` : ''}
      ${data.undatedCount ? `<p>${data.undatedCount} lezárt rendeléshez hiányzik az elszámoláshoz használható dátum.</p>` : ''}`;
  } catch (error) {
    if (request === settlementRequest) box.textContent = error.message;
  }
}

function statCard(label, value){
  return `<div style="background:#fff;border-radius:6px;padding:16px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.05)">
    <div style="font-size:1.6rem;font-weight:700">${value}</div>
    <div style="font-size:0.75rem;color:#7a828a;text-transform:uppercase;letter-spacing:.02em;margin-top:4px">${label}</div>
  </div>`;
}

let lastStatsByStatusRows = [];
async function loadStatsByStatus(){
  const status = document.getElementById('statsStatusSelect').value;
  const { from, to } = currentStatsRange();
  const rows = await api(`/admin/stats/by-status?status=${status}&from=${from}&to=${to}`);
  lastStatsByStatusRows = rows;
  const box = document.getElementById('statsByStatusResult');
  box.innerHTML = `
    <div class="preset-panel" style="background:#fff;padding:20px;border-radius:6px">
      <h3>${STATUS_LABELS[status]||status} (${rows.length} db)</h3>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
        <label style="font-size:0.85rem;color:var(--graphite-soft)">Számított %:</label>
        <input type="number" id="statsPercentInput" value="100" min="0" max="1000" step="1" style="width:80px;padding:6px;border:1px solid var(--line);border-radius:4px" oninput="renderStatsByStatusTable()">
        <span style="font-size:0.85rem;color:var(--graphite-soft)">% a nettó összegből</span>
      </div>
      <div id="statsByStatusTable"></div>
    </div>
  `;
  renderStatsByStatusTable();
}

function renderStatsByStatusTable(){
  const pct = parseFloat(document.getElementById('statsPercentInput').value) || 0;
  const rows = lastStatsByStatusRows;
  document.getElementById('statsByStatusTable').innerHTML = `
    <table id="customerTable"><thead><tr><th>Név</th><th>E-mail</th><th>Telefon</th><th>Beküldve</th><th>Nettó (Ft)</th><th>Nettó (zł)</th><th>Számított (${pct}%)</th></tr></thead><tbody>
      ${rows.map(r=>{
        const computed = r.price_huf ? Math.round(r.price_huf * pct / 100) : null;
        return `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td>${esc(r.phone)}</td><td>${new Date(r.created_at).toLocaleString('hu-HU')}</td><td>${r.price_huf?r.price_huf.toLocaleString('hu-HU')+' Ft':'—'}</td><td>${r.price_pln!=null?r.price_pln.toLocaleString('hu-HU')+' zł':'—'}</td><td>${computed!=null?computed.toLocaleString('hu-HU')+' Ft':'—'}</td></tr>`;
      }).join('') || '<tr><td colspan="7" style="color:#7a828a">Nincs találat.</td></tr>'}
    </tbody></table>
  `;
}

checkSession();

// ---------------------------------------------------------------
// Kiszállítási lista
// ---------------------------------------------------------------
let lastDeliveries = [];
let awaitingDeliveryMap;
let awaitingDeliveryMarkers;
let postalLocationsRequest;

function normalizeMapPlace(name) {
  return String(name || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

function awaitingDeliveryLocation(customer, postalLocations) {
  if (Number.isFinite(customer.delivery_lat) && Number.isFinite(customer.delivery_lng) &&
      Math.abs(customer.delivery_lat) <= 90 && Math.abs(customer.delivery_lng) <= 180) {
    return { point: [customer.delivery_lat, customer.delivery_lng], exact: true };
  }

  const postalCode = String(customer.zip || '').trim();
  const candidates = postalLocations.filter(([zip]) => zip === postalCode);
  const city = normalizeMapPlace(customer.city);
  const named = candidates.find(([, place]) => normalizeMapPlace(place) === city);
  const uniquePostal = candidates.length && candidates.every(([, , lat, lng]) =>
    lat === candidates[0][2] && lng === candidates[0][3]);
  const match = named || (uniquePostal ? candidates[0] : null);
  return match ? { point: match.slice(2), exact: false } : null;
}

async function loadAwaitingDeliveryMap() {
  const status = document.getElementById('awaitingMapStatus');
  status.textContent = 'Térkép betöltése…';
  try {
    if (!window.L) throw new Error('A térkép nem tölthető be.');
    postalLocationsRequest ||= fetch('hu-postal-coordinates.json')
      .then(response => {
        if (!response.ok) throw new Error('Az irányítószám-adatok nem érhetők el.');
        return response.json();
      })
      .catch(error => { postalLocationsRequest = null; throw error; });
    const [customers, postalLocations] = await Promise.all([api('/admin/customers'), postalLocationsRequest]);
    if (!document.getElementById('tabDeliveries').classList.contains('active')) return;
    if (!awaitingDeliveryMap) {
      awaitingDeliveryMap = L.map('awaitingDeliveryMap').setView([47.16, 19.5], 7);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(awaitingDeliveryMap);
      awaitingDeliveryMarkers = L.layerGroup().addTo(awaitingDeliveryMap);
    }
    awaitingDeliveryMap.invalidateSize();
    awaitingDeliveryMarkers.clearLayers();

    const waiting = awaitingDeliveryCustomers(customers);
    const scheduled = customers.filter(customer => customer.delivery_date && customerStatusGroup(customer) !== 'telepitve');
    const mapCustomers = new Map([...waiting, ...scheduled].map(customer => [customer.id, customer]));
    const locations = new Map();
    const unmapped = [];
    let exact = 0;
    for (const customer of mapCustomers.values()) {
      const location = awaitingDeliveryLocation(customer, postalLocations);
      if (!location) {
        unmapped.push(customer);
        continue;
      }
      if (location.exact) exact++;
      const key = location.point.join(',');
      if (!locations.has(key)) locations.set(key, { point: location.point, customers: [] });
      locations.get(key).customers.push({ customer, exact: location.exact });
    }
    for (const { point, customers: group } of locations.values()) {
      const popup = document.createElement('div');
      for (const { customer, exact } of group) {
        const line = document.createElement('p');
        line.textContent = (customer.name || 'Névtelen ügyfél') + (exact ? ' · pontos jelölő' : ' · irányítószám alapján');
        const orderAge = document.createElement('span');
        orderAge.style.display = 'block';
        const days = customer.days_since_order_accepted;
        orderAge.textContent = days === 0 ? 'Ma rendelte meg' : Number.isInteger(days)
          ? `${days} napja rendelte meg`
          : 'Nincs rögzített elfogadási dátum';
        line.append(orderAge);
        if (customer.delivery_date) {
          const deliveryDate = document.createElement('span');
          deliveryDate.style.display = 'block';
          deliveryDate.textContent = 'Kiszállításra beütemezve: ' + customer.delivery_date;
          line.append(deliveryDate);
        }
        popup.append(line);
      }
      const scheduledCount = group.filter(({ customer }) => customer.delivery_date).length;
      const locationColor = group.some(entry => entry.exact) ? '#21884e' : '#f2b705';
      L.circleMarker(point, {
        radius: group.length > 1 ? 10 : 7,
        color: scheduledCount ? '#2563eb' : '#20242a',
        weight: scheduledCount ? 4 : 2,
        fillColor: scheduledCount === group.length ? '#2563eb' : locationColor,
        fillOpacity: 0.9,
      }).bindPopup(popup).addTo(awaitingDeliveryMarkers);
    }
    const points = Array.from(locations.values(), entry => entry.point);
    if (points.length) awaitingDeliveryMap.fitBounds(points, { padding: [24, 24], maxZoom: 10 });
    else awaitingDeliveryMap.setView([47.16, 19.5], 7);
    status.textContent = `${mapCustomers.size} ügyfél · ${scheduled.length} beütemezve · ${exact} pontos · ${mapCustomers.size - exact - unmapped.length} hozzávetőleges · ${unmapped.length} hely nélkül`;
    const missing = document.getElementById('awaitingMapMissing');
    missing.hidden = unmapped.length === 0;
    missing.querySelector('ul').replaceChildren(...unmapped.map(customer => {
      const item = document.createElement('li');
      item.textContent = customer.name || 'Névtelen ügyfél';
      return item;
    }));
  } catch (error) {
    status.textContent = error.message || 'A térkép nem tölthető be.';
  }
}

async function loadDeliveries({ resetDate = false } = {}) {
  const data = await api('/admin/deliveries');
  lastDeliveries = data.deliveries;
  populateDeliveryDateFilter(resetDate);
  renderDeliveryTable(lastDeliveries);
}

function populateDeliveryDateFilter(resetDate) {
  const select = document.getElementById('deliveryDateFilter');
  const uniqueDates = [...new Set(lastDeliveries.map(c => c.delivery_date))].filter(Boolean).sort();
  const previousValue = select.value;
  select.innerHTML = '<option value="__all__">Összes nap együtt</option>' +
    uniqueDates.map(d => {
      const count = lastDeliveries.filter(c => c.delivery_date === d).length;
      return `<option value="${d}">${new Date(d).toLocaleDateString('hu-HU')} (${count} fuvar)</option>`;
    }).join('');
  if (!resetDate && (previousValue === '__all__' || uniqueDates.includes(previousValue))) {
    select.value = previousValue;
    return;
  }

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest' }).format(new Date());
  select.value = uniqueDates.includes(today) ? today : (uniqueDates.at(-1) || '__all__');
}

function renderDeliveryTable(rows) {
  const filterValue = document.getElementById('deliveryDateFilter').value;
  const filtered = (!filterValue || filterValue === '__all__') ? rows : rows.filter(c => c.delivery_date === filterValue);
  const tbody = document.getElementById('deliveryTableBody');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:var(--graphite-soft)">Erre a napra nincs kiszállításhoz rendelt ügyfél.</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(c => {
    const sentLabel = c.delivery_notice_sent_at
      ? `Kiküldve (${new Date(c.delivery_notice_sent_at).toLocaleDateString('hu-HU')})`
      : 'Még nem küldve';
    const currentAddress = c.delivery_address || c.resolved_address || '';
    const pinLabel = (c.delivery_lat != null && c.delivery_lng != null) ? '📍 Pontos hely beállítva' : '📍 Pontos hely megadása';
    const customerEditedNotice = c.delivery_customer_edited_at ? `
        <div style="background:#fff7e0;border:1px solid #F2B705;border-radius:4px;padding:6px 8px;margin-top:6px;font-size:0.78rem">
          ⚠️ Az ügyfél módosította (${new Date(c.delivery_customer_edited_at).toLocaleString('hu-HU')})
          <button class="btn-ghost" style="font-size:0.72rem;padding:2px 6px;margin-left:4px" onclick="acknowledgeDeliveryEdit(${c.id})">Nyugtázás</button>
        </div>` : '';
    return `
      <tr>
        <td><input type="number" value="${c.delivery_sequence ?? ''}" placeholder="—" onchange="updateDeliveryField(${c.id}, {sequence:this.value})" style="width:60px"></td>
        <td><input type="date" value="${c.delivery_date || ''}" onchange="updateDeliveryField(${c.id}, {deliveryDate:this.value})" style="width:140px"></td>
        <td><input type="text" value="${esc(c.delivery_time || '')}" placeholder="pl. 10:00" onchange="updateDeliveryField(${c.id}, {deliveryTime:this.value})" style="width:90px"></td>
        <td>${esc(c.name || '')}</td>
        <td>
          <input type="text" value="${esc(currentAddress)}" onchange="updateDeliveryField(${c.id}, {deliveryAddress:this.value})" style="width:220px" placeholder="Kiszállítási cím">
          ${customerEditedNotice}
        </td>
        <td>${esc(c.phone || '')}</td>
        <td><input type="number" value="${c.delivery_remaining_amount ?? ''}" placeholder="0" onchange="updateDeliveryField(${c.id}, {remainingAmount:this.value})" style="width:110px"></td>
        <td style="white-space:nowrap">
          ${c.maps_link ? `<a href="${c.maps_link}" target="_blank" style="display:block;margin-bottom:4px">Megnyitás térképen</a>` : '<span style="color:var(--graphite-soft)">nincs cím</span>'}
          <button class="btn-ghost" style="font-size:0.75rem;padding:4px 8px" onclick="setPreciseLocation(${c.id})">${pinLabel}</button>
          ${(c.delivery_lat != null) ? `<button class="btn-ghost" style="font-size:0.75rem;padding:4px 8px" onclick="clearPreciseLocation(${c.id})">Pin törlése</button>` : ''}
        </td>
        <td style="font-size:0.82rem;color:var(--graphite-soft)">${sentLabel}</td>
        <td style="white-space:nowrap">
          <button class="btn-secondary" onclick="sendDeliveryNotice(${c.id})">Email küldése</button>
          <button class="btn-ghost" onclick="removeFromDeliveryList(${c.id})">Eltávolítás</button>
        </td>
      </tr>`;
  }).join('');
}

async function updateDeliveryField(customerId, payload) {
  try {
    await api(`/admin/customers/${customerId}/delivery`, { method: 'POST', body: JSON.stringify(payload) });
    loadDeliveries();
  } catch (e) { alert(e.message); }
}

async function openFullRoute() {
  const date = document.getElementById('deliveryDateFilter').value;
  if (!date || date === '__all__') return alert('Válassz ki egy konkrét napot a szűrőben (nem "Összes nap együtt"-et), hogy az útvonalat meg tudjuk nyitni.');
  try {
    const data = await api(`/admin/deliveries/route?date=${date}`);
    window.open(data.routeLink, '_blank');
  } catch (e) { alert(e.message); }
}

async function setPreciseLocation(customerId) {
  const text = prompt('Illeszd be ide a Google Maps linket (megosztott hely-link, vagy a böngésző címsorából másolt URL), vagy közvetlenül a koordinátákat "szélesség,hosszúság" formában:');
  if (!text) return;
  try {
    const parsed = await api('/admin/deliveries/parse-maps-link', { method: 'POST', body: JSON.stringify({ text }) });
    await updateDeliveryField(customerId, { lat: parsed.lat, lng: parsed.lng });
  } catch (e) { alert(e.message); }
}

async function clearPreciseLocation(customerId) {
  await updateDeliveryField(customerId, { lat: '', lng: '' });
}

async function acknowledgeDeliveryEdit(customerId) {
  try {
    await api(`/admin/customers/${customerId}/delivery/acknowledge-edit`, { method: 'POST' });
    loadDeliveries();
  } catch (e) { alert(e.message); }
}

function openDriverList() {
  const date = document.getElementById('driverListDate').value;
  if (!date) return alert('Válassz dátumot a sofőr-listához.');
  api('/admin/deliveries').then(data => {
    const rows = data.deliveries.filter(c => c.delivery_date === date);
    if (!rows.length) return alert('Erre a dátumra nincs kiszállítás a listában.');
    const rowsHtml = rows.map(c => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #ddd">${esc(c.delivery_time || '')}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd">${esc(c.name || '')}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd">${esc(c.delivery_address || c.resolved_address || '')}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd">${esc(c.phone || '')}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd">${c.maps_link ? `<a href="${c.maps_link}" target="_blank">Térkép</a>` : ''}</td>
      </tr>`).join('');
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html lang="hu"><head><meta charset="UTF-8"><title>Sofőr-lista — ${date}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px} h1{font-size:1.3rem} table{border-collapse:collapse;width:100%} th{text-align:left;padding:8px;border-bottom:2px solid #333}</style>
      </head><body>
      <h1>Sofőr-lista — ${date}</h1>
      <table><thead><tr><th>Időpont</th><th>Név</th><th>Cím</th><th>Telefon</th><th>Térkép</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
      </body></html>`);
    win.document.close();
  }).catch(e => alert(e.message));
}

async function removeFromDeliveryList(customerId) {
  if (!confirm('Biztosan eltávolítod ezt az ügyfelet a kiszállítási listáról?')) return;
  try {
    await api(`/admin/customers/${customerId}/delivery`, {
      method: 'POST',
      body: JSON.stringify({ deliveryDate: '', deliveryTime: '', remainingAmount: '' }),
    });
    loadDeliveries();
  } catch (e) { alert(e.message); }
}

async function sendDeliveryNotice(customerId) {
  if (!confirm('Elküldöd az ügyfélnek a kiszállítási értesítő emailt (dátum + helyszíni fizetendő összeg)?')) return;
  try {
    await api(`/admin/customers/${customerId}/send-delivery-notice`, { method: 'POST' });
    alert('Értesítő kiküldve.');
    loadDeliveries();
  } catch (e) { alert(e.message); }
}

function filterDeliveryCustomerOptions() {
  const q = document.getElementById('deliveryCustomerSearch').value.trim().toLowerCase();
  const select = document.getElementById('deliveryCustomerSelect');
  if (!q) { select.style.display = 'none'; select.innerHTML = ''; return; }
  const matches = allCustomers.filter(c =>
    (c.name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q)
  ).slice(0, 30);
  // FONTOS: egy <select> elem — ha a lista-stílusú (size>1) select opciói frissülnek, a böngésző
  // automatikusan az ELSŐ opciót jelöli ki kiválasztottként, MÉG AKKOR IS, ha a felhasználó ténylegesen
  // rá sem kattintott egyikre sem. Emiatt korábban simán a keresési találatok közül az első (esetleg
  // nem a szándékolt) ügyfél lett hozzáadva, vagy — ha a keresés 0 találatot adott — a "Hozzáadás"
  // gomb hibaüzenetet dobott, mert nem volt kiválasztható opció. Egy üres, nem-választható
  // "placeholder" opció elé szúrásával biztosítjuk, hogy a select.value tényleg üres maradjon,
  // amíg a felhasználó nem kattint aktívan egy konkrét névre.
  const placeholder = '<option value="" disabled selected>— Válassz a találatok közül —</option>';
  select.innerHTML = placeholder + matches.map(c => `<option value="${c.id}">${esc(c.name || '(név nélkül)')} — ${esc(c.email || '')}</option>`).join('');
  select.style.display = matches.length ? 'block' : 'none';
  if (!matches.length) {
    select.innerHTML = '<option value="" disabled selected>Nincs találat ezzel a névvel/emaillel</option>';
    select.style.display = 'block';
  }
}

async function addToDeliveryList() {
  if (!allCustomers.length) {
    // Biztonsági háló: ha a Kiszállítás fület nagyon hamar nyitották meg, és az ügyféllista még
    // nem töltődött be a háttérben, most pótoljuk, mielőtt hibát dobnánk.
    await loadCustomers();
  }
  const select = document.getElementById('deliveryCustomerSelect');
  const customerId = select.value;
  const date = document.getElementById('deliveryNewDate').value;
  const sequence = document.getElementById('deliveryNewSequence').value;
  if (!customerId) return alert('Válassz ki egy ügyfelet a listából (kattints rá a keresési találatok közül).');
  if (!date) return alert('Add meg a kiszállítás dátumát.');
  try {
    await api(`/admin/customers/${customerId}/delivery`, {
      method: 'POST',
      body: JSON.stringify({ deliveryDate: date, deliveryTime: '', remainingAmount: '', sequence }),
    });
    document.getElementById('deliveryCustomerSearch').value = '';
    document.getElementById('deliveryCustomerSelect').style.display = 'none';
    document.getElementById('deliveryCustomerSelect').innerHTML = '';
    document.getElementById('deliveryNewDate').value = '';
    document.getElementById('deliveryNewSequence').value = '';
    await loadDeliveries();
    // Az imént hozzáadott nap szűrőjére állunk, hogy azonnal lássa az admin az új sort.
    document.getElementById('deliveryDateFilter').value = date;
    renderDeliveryTable(lastDeliveries);
  } catch (e) { alert(e.message); }
}

async function quickAddDeliveryCustomer() {
  const name = document.getElementById('quickAddName').value.trim();
  const phone = document.getElementById('quickAddPhone').value.trim();
  const address = document.getElementById('quickAddAddress').value.trim();
  const date = document.getElementById('quickAddDate').value;
  const sequence = document.getElementById('quickAddSequence').value;
  if (!name) return alert('A név megadása kötelező.');
  if (!date) return alert('Add meg a kiszállítás dátumát.');
  try {
    await api('/admin/deliveries/quick-add', {
      method: 'POST',
      body: JSON.stringify({ name, phone, address, deliveryDate: date, deliveryTime: '', remainingAmount: '', sequence }),
    });
    document.getElementById('quickAddName').value = '';
    document.getElementById('quickAddPhone').value = '';
    document.getElementById('quickAddAddress').value = '';
    document.getElementById('quickAddDate').value = '';
    document.getElementById('quickAddSequence').value = '';
    await loadDeliveries();
    document.getElementById('deliveryDateFilter').value = date;
    renderDeliveryTable(lastDeliveries);
  } catch (e) { alert(e.message); }
}
