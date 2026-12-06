const http = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const password = process.env.SALON_PASSWORD;
if (!password) throw new Error('Set SALON_PASSWORD before starting.');
const webhookUrl = process.env.SALON_N8N_WEBHOOK_URL;
const webhookSecret = process.env.SALON_N8N_WEBHOOK_SECRET;
if (Boolean(webhookUrl) !== Boolean(webhookSecret)) {
  throw new Error('Set both SALON_N8N_WEBHOOK_URL and SALON_N8N_WEBHOOK_SECRET, or neither.');
}
const db = new DatabaseSync(process.env.SALON_DB || join(__dirname, 'salon.sqlite'));
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY, day TEXT NOT NULL, start INTEGER NOT NULL,
    end INTEGER NOT NULL, service TEXT NOT NULL, customer TEXT NOT NULL, phone TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS appointments_day ON appointments(day, start);
  CREATE TABLE IF NOT EXISTS booking_sequence (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), last_id INTEGER NOT NULL);
  INSERT OR IGNORE INTO booking_sequence SELECT 1, COALESCE(MAX(id), 0) FROM appointments;
  CREATE TABLE IF NOT EXISTS telegram_alerts (
    booking_id INTEGER PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt INTEGER NOT NULL DEFAULT 0
  );
`);

const services = { Haircut: 45, 'Wash & Blow Dry': 30, 'Hair Color': 120 };
const open = 9 * 60;
const close = 18 * 60;
const schedule = db.prepare('SELECT * FROM appointments WHERE day = ? ORDER BY start');
const overlap = db.prepare('SELECT id FROM appointments WHERE day = ? AND start < ? AND end > ? LIMIT 1');
const nextId = db.prepare('UPDATE booking_sequence SET last_id = last_id + 1 RETURNING last_id');
const insert = db.prepare('INSERT INTO appointments(id,day,start,end,service,customer,phone) VALUES (?,?,?,?,?,?,?)');
const enqueue = db.prepare('INSERT INTO telegram_alerts(booking_id) VALUES (?)');
const claim = db.prepare(`
  UPDATE telegram_alerts SET next_attempt = ?
  WHERE booking_id = (
    SELECT booking_id FROM telegram_alerts WHERE status = 'pending' AND next_attempt <= ?
    ORDER BY next_attempt, booking_id LIMIT 1
  )
  RETURNING booking_id, attempts
`);
const appointment = db.prepare('SELECT day, start, service FROM appointments WHERE id = ?');
const setDelivery = db.prepare('UPDATE telegram_alerts SET status = ?, attempts = ?, next_attempt = ? WHERE booking_id = ?');
const ownerSchedule = db.prepare(`
  SELECT a.*, t.status AS telegram_status FROM appointments a
  LEFT JOIN telegram_alerts t ON t.booking_id = a.id WHERE a.day = ? ORDER BY a.start
`);
const format = (minute) => [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, '0')).join(':');
const yangon = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Yangon', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function clock() {
  const { year, month, day, hour, minute } = Object.fromEntries(yangon.formatToParts().map(part => [part.type, part.value]));
  return { day: `${year}-${month}-${day}`, minute: Number(hour) * 60 + Number(minute) };
}

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === day;
}

function future(day, start) {
  const now = clock();
  return day > now.day || (day === now.day && start > now.minute);
}

function reserve(day, start, end, service, customer, phone) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (overlap.get(day, end, start)) {
      db.exec('ROLLBACK');
      return null;
    }
    const { last_id: id } = nextId.get();
    insert.run(id, day, start, end, service, customer, phone);
    if (webhookUrl && service !== 'Blocked') enqueue.run(id);
    db.exec('COMMIT');
    return id;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function authorized(req) {
  const supplied = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from('Basic ' + Buffer.from('owner:' + password).toString('base64'));
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function notifyBooking(booking) {
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Salon-Webhook-Key': webhookSecret },
      body: JSON.stringify(booking),
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (!response.ok) console.error('Booking %d: notification returned HTTP %d', booking.bookingId, response.status);
    return { sent: response.ok, retryable: response.status === 408 || response.status === 429 || response.status >= 500 };
  } catch {
    console.error('Booking %d: notification could not be delivered', booking.bookingId);
    return { sent: false, retryable: true };
  }
}

const retryDelays = [5000, 30000];
let delivering = false;
async function deliverAlerts() {
  if (!webhookUrl || delivering) return;
  delivering = true;
  try {
    let job;
    while ((job = claim.get(Date.now() + 60000, Date.now()))) {
      const row = appointment.get(job.booking_id);
      if (!row) continue;
      const outcome = await notifyBooking({
        bookingId: job.booking_id, date: row.day, time: format(row.start), service: row.service,
      });
      const delay = retryDelays[job.attempts];
      const retry = !outcome.sent && outcome.retryable && delay !== undefined;
      const status = outcome.sent ? 'sent' : retry ? 'pending' : 'failed';
      setDelivery.run(status, job.attempts + 1, retry ? Date.now() + delay : 0, job.booking_id);
    }
  } catch (error) {
    console.error('Could not process Telegram queue: %s', error.message);
  } finally {
    delivering = false;
  }
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return null;
  let input = '';
  for await (const chunk of req) {
    input += chunk;
    if (input.length > 8192) return null;
  }
  try {
    const value = JSON.parse(input);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

const html = readFileSync(join(__dirname, 'index.html'));
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const owner = url.pathname === '/owner' || url.pathname.startsWith('/api/owner/');
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  if (owner && !authorized(req)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Salon calendar"');
    return send(401, { error: 'Owner login required.' });
  }
  try {
    if (req.method === 'GET' && ['/', '/owner'].includes(url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    const day = url.searchParams.get('day') || '';
    if (req.method === 'GET' && url.pathname === '/api/services') return send(200, { services, today: clock().day });
    if (req.method === 'GET' && url.pathname === '/api/slots') {
      const service = url.searchParams.get('service');
      if (!validDay(day) || !Object.hasOwn(services, service)) return send(400, { error: 'Choose a valid date and service.' });
      const slots = [];
      const rows = schedule.all(day);
      for (let start = open; start + services[service] <= close; start += 15) {
        const end = start + services[service];
        if (future(day, start) && !rows.some(row => row.start < end && row.end > start)) slots.push({ start, label: format(start) });
      }
      return send(200, slots);
    }
    if (req.method === 'GET' && url.pathname === '/api/owner/day') {
      if (!validDay(day)) return send(400, { error: 'Choose a valid date.' });
      return send(200, ownerSchedule.all(day).map(row => ({ ...row, from: format(row.start), to: format(row.end) })));
    }
    if (req.method === 'POST' && ['/api/book', '/api/owner/book', '/api/owner/block'].includes(url.pathname)) {
      const input = await body(req);
      if (!input) return send(400, { error: 'Invalid request.' });
      const { day, start } = input;
      const block = url.pathname === '/api/owner/block';
      const service = block ? 'Blocked' : input.service;
      const duration = block ? input.duration : (Object.hasOwn(services, service) ? services[service] : 0);
      const customer = typeof input.customer === 'string' ? input.customer.trim() : '';
      const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
      const end = start + duration;
      if (typeof day !== 'string' || !validDay(day) || !Number.isInteger(start) || start % 15 ||
          !Number.isInteger(duration) || duration <= 0 || duration % 15 || start < open || end > close ||
          !future(day, start) || customer.length > 100 || (!block && (!customer || !/^\+?[0-9 ()-]{7,22}$/.test(phone) || phone.replace(/\D/g, '').length < 7))) {
        return send(400, { error: 'Check the date, time and contact details.' });
      }
      const id = reserve(day, start, end, service, customer || 'Unavailable', phone);
      if (!id) return send(409, { error: 'This time is already taken. Choose another time.' });
      const time = format(start);
      if (!block) void deliverAlerts();
      return send(201, { id, day, time });
    }
    const retryAlert = /^\/api\/owner\/appointments\/(\d+)\/retry-alert$/.exec(url.pathname);
    if (req.method === 'POST' && retryAlert) {
      if (!await body(req)) return send(400, { error: 'Invalid request.' });
      if (!webhookUrl) return send(409, { error: 'Telegram is not configured.' });
      const result = db.prepare(`
        UPDATE telegram_alerts SET status = 'pending', attempts = 0, next_attempt = 0
        WHERE booking_id = ? AND status = 'failed'
      `).run(Number(retryAlert[1]));
      if (!result.changes) return send(409, { error: 'There is no failed alert to retry.' });
      void deliverAlerts();
      return send(202, { queued: true });
    }
    const cancel = /^\/api\/owner\/appointments\/(\d+)$/.exec(url.pathname);
    if (req.method === 'DELETE' && cancel) {
      const result = db.prepare('DELETE FROM appointments WHERE id = ?').run(Number(cancel[1]));
      return result.changes ? send(200, { removed: true }) : send(404, { error: 'Appointment not found.' });
    }
    return send(404, { error: 'Not found.' });
  } catch (error) {
    console.error(error.message);
    return send(500, { error: 'Could not complete the request. Please try again.' });
  }
});
server.listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1', () => {
  console.log('Salon booking is listening on port ' + server.address().port);
  if (webhookUrl) {
    setInterval(deliverAlerts, 1000).unref();
    void deliverAlerts();
  }
});
