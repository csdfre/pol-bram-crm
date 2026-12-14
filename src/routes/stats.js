const express = require('express');
const db = require('../../db');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
router.use(requireAuth);

const ORDERED_STATUSES = ['ajanlat_elfogadva', 'megrendelolap_kikuldve', 'megrendelolap_elfogadva', 'elolegszamla_kikuldve', 'telepitve', 'garancialis_problema'];

// FONTOS: a dátum-szűrést a SQLite saját date() függvényével normalizáljuk mindkét oldalon
// (a created_at ISO-időbélyegét ÉS a from/to határokat is), nem nyers szöveg-összehasonlítással.
// Ez megbízhatóbb, mint a korábbi "created_at >= from AND created_at <= to+'T23:59:59.999Z'"
// string-konkatenációs megoldás — az utóbbi elméletileg működik tiszta ISO-formátumú adatokon, de
// bármilyen apró formátum-eltérés (pl. régebbi, kézzel beszúrt rekord más dátumformátummal) esetén
// csendben rossz (akár nulla) találatot adhat. A date() function mindkét oldalon YYYY-MM-DD alakra
// hozza az értékeket, így a tartomány-szűrés az órától/formátumtól függetlenül helyesen működik.
const inRange = `date(created_at) >= date(?) AND date(created_at) <= date(?)`;

router.get('/summary', (req, res) => {
  const from = req.query.from || '1970-01-01';
  const to = req.query.to || '2999-12-31';

  const offersSent = db.prepare(`SELECT COUNT(*) c FROM customers WHERE offer_sent_at IS NOT NULL AND ${inRange}`).get(from, to).c;

  const orderedPlaceholders = ORDERED_STATUSES.map(() => '?').join(',');
  const ordered = db.prepare(`SELECT COUNT(*) c FROM customers WHERE status IN (${orderedPlaceholders}) AND ${inRange}`).get(...ORDERED_STATUSES, from, to).c;

  const rejected = db.prepare(`SELECT COUNT(*) c FROM customers WHERE status = 'elutasitva' AND ${inRange}`).get(from, to).c;
  const noResponse = db.prepare(`SELECT COUNT(*) c FROM customers WHERE status = 'ajanlat_kikuldve' AND ${inRange}`).get(from, to).c;

  const avgRow = db.prepare(`SELECT AVG(price_huf) a FROM customers WHERE status IN (${orderedPlaceholders}) AND price_huf IS NOT NULL AND ${inRange}`).get(...ORDERED_STATUSES, from, to);
  const avgOrderValueNet = avgRow.a ? Math.round(avgRow.a) : 0;

  const typeBreakdown = db.prepare(`
    SELECT COALESCE(garage_type_used, 'Egyedi összeállítás') AS type_name, COUNT(*) c
    FROM customers WHERE ${inRange}
    GROUP BY type_name ORDER BY c DESC
  `).all(from, to);

  const statusBreakdown = db.prepare(`
    SELECT status, COUNT(*) c FROM customers WHERE ${inRange} GROUP BY status
  `).all(from, to);

  res.json({
    from, to,
    offersSent,
    ordered,
    rejected,
    noResponse,
    avgOrderValueNet,
    typeBreakdown,
    statusBreakdown,
  });
});

// Egy adott státuszú ügyfelek listája (dátum-intervallumon belül)
router.get('/by-status', (req, res) => {
  const { status } = req.query;
  const from = req.query.from || '1970-01-01';
  const to = req.query.to || '2999-12-31';
  if (!status) return res.status(400).json({ error: 'Hiányzik a status paraméter.' });

  const rows = db.prepare(`
    SELECT id, name, email, phone, created_at, price_huf, price_breakdown FROM customers
    WHERE status = ? AND ${inRange}
    ORDER BY created_at DESC
  `).all(status, from, to);
  const result = rows.map(r => {
    let totalPLN = null;
    if (r.price_breakdown) {
      try { totalPLN = JSON.parse(r.price_breakdown).totalPLN; } catch (e) { /* ignore */ }
    }
    return { id: r.id, name: r.name, email: r.email, phone: r.phone, created_at: r.created_at, price_huf: r.price_huf, price_pln: totalPLN };
  });
  res.json(result);
});

const settlementDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest' });
const settlementLimit = 5_000_000;

function localSettlementDate(timestamp) {
  if (!timestamp) return null;
  const time = Date.parse(timestamp);
  return Number.isFinite(time) ? settlementDateFormat.format(time) : null;
}

function settlementNet(row) {
  let quote = {};
  try {
    quote = JSON.parse(row.price_breakdown || '{}') || {};
  } catch {
    // Régi rekordnál a mentett ár külön mezőben is elérhető lehet.
  }
  const positive = amount => {
    const value = Number(amount);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const automaticNet = positive(quote.totalHUF);
  if (!quote.manuallyEdited && automaticNet !== null) return Math.round(automaticNet);

  const savedPrice = positive(quote.displayTotal) ?? positive(row.price_huf);
  if (savedPrice === null) return null;
  if (quote.displayLabel === 'nettó' || (quote.displayLabel !== 'bruttó' && quote.vatRequested === true)) {
    return Math.round(savedPrice);
  }

  // A jelöletlen mentett árat bruttóként kezeljük az elszámolásban.
  const rate = Number.isFinite(quote.vatRate) && quote.vatRate >= 0 ? quote.vatRate : 0.27;
  return Math.round(savedPrice / (1 + rate));
}

router.get('/settlement', (req, res) => {
  const { from, to } = req.query;
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!isDate(from) || !isDate(to) || from > to) {
    return res.status(400).json({ error: 'Adj meg érvényes napi, havi vagy dátumtartományos időszakot.' });
  }

  const today = settlementDateFormat.format(new Date());
  const customers = db.prepare(`
    SELECT c.id, c.name, c.price_huf, c.price_breakdown, c.delivery_completed_at, c.delivery_date,
           l.installed_at, l.notified_at
    FROM customers c
    LEFT JOIN (
      SELECT customer_id, MIN(changed_at) AS installed_at,
             MIN(CASE WHEN note = 'Garázs telepítve, értesítés kiküldve' THEN changed_at END) AS notified_at
      FROM status_log WHERE status = 'telepitve' GROUP BY customer_id
    ) l ON l.customer_id = c.id
    WHERE c.status = 'telepitve' OR NULLIF(c.delivery_completed_at, '') IS NOT NULL OR l.installed_at IS NOT NULL
  `).all();

  const rows = [];
  let undatedCount = 0;
  let unknownNetCount = 0;
  let totalNet = 0;
  for (const customer of customers) {
    const loggedDate = localSettlementDate(customer.installed_at);
    const scheduledDate = isDate(customer.delivery_date) && customer.delivery_date <= (loggedDate || today)
      ? customer.delivery_date : null;
    const date = localSettlementDate(customer.delivery_completed_at) ||
      localSettlementDate(customer.notified_at) || scheduledDate || loggedDate;
    if (!date) {
      undatedCount++;
      continue;
    }
    if (date < from || date > to) continue;

    const netHuf = settlementNet(customer);
    if (netHuf === null) unknownNetCount++;
    else totalNet += netHuf;
    rows.push({ id: customer.id, name: customer.name, date, netHuf });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  const baseAtSeven = Math.min(totalNet, settlementLimit);
  const baseAtFive = Math.max(0, totalNet - settlementLimit);
  const commissionAtSeven = Math.round(baseAtSeven * 7 / 100);
  const commissionAtFive = Math.round(baseAtFive * 5 / 100);
  res.json({ rows, totalNet, baseAtSeven, baseAtFive, commissionAtSeven, commissionAtFive,
    totalCommission: commissionAtSeven + commissionAtFive, unknownNetCount, undatedCount });
});

module.exports = router;
