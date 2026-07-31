(function () {
  const SUPABASE_URL = 'https://axampuprcnauxbbijmmt.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_NFuFkO0tybTuMvYOQekQmA_62araOjM';
  let db;
  let activeToken = '';

  async function initialise() {
    const lib = window.supabase || window.Supabase;
    if (!lib) return setTimeout(initialise, 50);
    db = lib.createClient(SUPABASE_URL, SUPABASE_KEY);
    activeToken = new URLSearchParams(window.location.search).get('t') || '';
    if (activeToken) {
      document.getElementById('phone-lookup-form').hidden = true;
      await loadStatusByToken();
      setInterval(loadCurrentStatus, 30000);
    }
  }

  async function loadCurrentStatus() {
    if (activeToken) return loadStatusByToken();
    const phone = document.getElementById('lookup-phone').value.trim();
    if (phone) return loadStatusByPhone(phone, false);
  }

  async function loadStatusByToken() {
    const { data, error } = await db.rpc('callback_queue_status', { token: activeToken });
    if (error) return showError(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return showNotFound();
    renderStatus(row);
  }

  async function loadStatusByPhone(phone, showChecking = true) {
    if (showChecking) setNote('Checking callback queue...');
    const { data, error } = await db.rpc('callback_queue_status_by_phone', { phone });
    if (error) return showError(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return showNotFound();
    renderStatus(row);
    setInterval(loadCurrentStatus, 30000);
  }

  function renderStatus(row) {
    document.getElementById('status-heading').textContent = row.customer_heading || 'Your callback request';
    document.getElementById('status-message').textContent = row.customer_message || 'Your callback request is in the queue.';
    document.getElementById('status-grid').hidden = false;
    document.getElementById('status-position').textContent = row.shows_queue_position && openStatus(row.status) ? `#${row.queue_position}` : '-';
    document.getElementById('status-estimate').textContent = estimateLabel(row);
    document.getElementById('status-state').textContent = statusLabel(row.status);
    document.getElementById('cancel-request').disabled = !activeToken || !openStatus(row.status);
    setNote(activeToken ? '' : 'To cancel your callback, use the secure link from your text message.');
  }

  async function cancelRequest() {
    if (!activeToken || !confirm('Cancel your callback request?')) return;
    const { data, error } = await db.rpc('cancel_callback_request', { token: activeToken });
    if (error) return setNote(error.message, true);
    setNote(data ? 'Your callback request has been cancelled.' : 'This callback request could not be cancelled.');
    await loadStatusByToken();
  }

  function estimateLabel(row) {
    if (!openStatus(row.status)) return '-';
    if (!row.shows_estimate || row.estimated_minutes === null) return 'No exact estimate';
    if (row.estimated_minutes <= 0) return 'Next available';
    if (row.estimated_minutes < 60) return `About ${row.estimated_minutes} min`;
    return `About ${Math.round(row.estimated_minutes / 60)} hr`;
  }

  function showNotFound() {
    document.getElementById('status-heading').textContent = 'No callback queued';
    document.getElementById('status-message').innerHTML = 'Sorry, you do not have a phone call queued. If you need to get in contact, visit <a href="contact.html">contact</a>.';
    document.getElementById('status-grid').hidden = true;
    document.getElementById('cancel-request').disabled = true;
    setNote('');
  }

  function showError(message) {
    document.getElementById('status-heading').textContent = 'We could not load this callback';
    document.getElementById('status-message').textContent = message;
    document.getElementById('status-grid').hidden = true;
    document.getElementById('cancel-request').disabled = true;
    setNote(message, true);
  }

  function openStatus(value) {
    return ['pending', 'waiting', 'in_progress'].includes(value);
  }

  function statusLabel(value) {
    return ({ pending: 'In queue', waiting: 'In queue', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled', cancelled_by_customer: 'Cancelled by customer', cancelled_by_admin: 'Cancelled by admin' })[value] || value || 'In queue';
  }

  function setNote(message, error = false) {
    const element = document.getElementById('status-note');
    element.textContent = message || '';
    element.classList.toggle('error', error);
  }

  document.getElementById('phone-lookup-form').addEventListener('submit', event => {
    event.preventDefault();
    activeToken = '';
    loadStatusByPhone(document.getElementById('lookup-phone').value.trim());
  });
  document.getElementById('cancel-request').addEventListener('click', cancelRequest);
  initialise();
}());
