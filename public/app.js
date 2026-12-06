// Framework-free dashboard. State lives in one object; render() is a pure
// projection of state; all user-provided strings are escaped below.
const state = {
  tasks: [],
  summary: null,
  filter: 'open'
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

// Format due dates for the owner dashboard; chat output has its own formatter.
function fmtDue(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'No due date';
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today ${time}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ` ${time}`;
}

function isoToLocalInput(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isOverdue(task) {
  return task.status !== 'done' && new Date(task.dueAt).getTime() < Date.now();
}

function render() {
  const list = $('task-list');
  const rows = state.filter === 'open' ? state.tasks.filter((t) => t.status !== 'done') : state.tasks;
  if (!rows.length) {
    list.innerHTML = `<div class="empty">${state.filter === 'open' ? 'Nothing open. Nice work.' : 'No tasks yet. Create the first one.'}</div>`;
    return;
  }
  list.innerHTML = rows
    .map((t) => {
      const overdue = isOverdue(t);
      const done = t.status === 'done';
      const initials = (t.assignee || '?').trim().slice(0, 1).toUpperCase();
      return `
        <div class="task ${done ? 'done' : ''}">
          <input class="check" type="checkbox" ${done ? 'checked disabled' : ''} data-id="${t.id}" aria-label="Complete ${escapeHtml(t.title)}" />
          <div class="task-main">
            <div class="task-title">${escapeHtml(t.title)}</div>
            <div class="task-meta">
              <span class="avatar">${escapeHtml(initials)}</span>
              <span>${escapeHtml(t.assignee || 'Unassigned')}</span>
              <span>·</span>
              <span>${escapeHtml(fmtDue(t.dueAt))}</span>
              ${overdue ? '<span class="pill overdue">Overdue</span>' : ''}
              ${done ? '<span class="pill done">Done</span>' : ''}
            </div>
          </div>
        </div>`;
    })
    .join('');

  list.querySelectorAll('.check:not(:disabled)').forEach((el) => {
    el.addEventListener('change', () => completeTask(Number(el.dataset.id)));
  });
}

// Keep summary cards and the weekly panel in sync with the same task list.
function renderSummary() {
  const s = state.summary;
  if (!s) return;
  $('stat-open').textContent = s.open;
  $('stat-overdue').textContent = s.overdue;
  $('stat-done').textContent = s.done;
  $('stat-rate').textContent = `${s.completionRate}%`;
  $('week-badge').textContent = `${s.total} tasks`;
  $('week-rate').textContent = `${s.completionRate}%`;
  $('week-count').textContent = `${s.done} / ${s.total} done`;
  $('week-bar').style.width = `${s.completionRate}%`;
  $('people').innerHTML = s.byAssignee.length
    ? s.byAssignee
        .map(
          (p) => `
        <div class="person">
          <span class="person-left"><span class="avatar">${escapeHtml((p.assignee || '?').slice(0, 1).toUpperCase())}</span>${escapeHtml(p.assignee)}</span>
          <span>${p.done} / ${p.total}</span>
        </div>`
        )
        .join('')
    : '<div class="muted" style="font-size:11.5px">No tasks yet.</div>';
}

async function load() {
  try {
    const res = await fetch('/api/tasks');
    const data = await res.json();
    state.tasks = data.tasks || [];
    state.summary = data.summary || null;
    render();
    renderSummary();
  } catch (err) {
    $('task-list').innerHTML = '<div class="empty">Could not load tasks. Is the server running?</div>';
    console.error(err);
  }
}

// Completing a task is idempotent on the server; a full reload keeps the
// dashboard consistent without optimistic-state complexity.
async function completeTask(id) {
  try {
    const res = await fetch(`/api/tasks/${id}/complete`, { method: 'POST' });
    if (!res.ok) throw new Error('failed');
    await load();
    toast('Task completed. One less thing.');
  } catch {
    toast('Could not complete task.');
  }
}

async function createTask(payload) {
  const res = await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Could not create task');
  }
  await load();
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2400);
}

function setupDate() {
  const now = new Date();
  const h = now.getHours();
  const part = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  $('daypart').textContent = part;
  $('today-label').textContent = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });
}

function setupDialog() {
  const dialog = $('task-dialog');
  const form = $('task-form');
  const err = $('form-error');

  $('add-open').addEventListener('click', () => {
    err.hidden = true;
    form.reset();
    dialog.showModal();
    form.querySelector('input[name="title"]').focus();
  });
  $('cancel-add').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();
    if (!title) {
      err.textContent = 'A title is required.';
      err.hidden = false;
      return;
    }
    const dueLocal = String(data.get('dueAt') || '');
    const payload = {
      title,
      assignee: String(data.get('assignee') || '').trim() || 'Unassigned',
      dueAt: dueLocal ? new Date(dueLocal).toISOString() : undefined
    };
    try {
      await createTask(payload);
      dialog.close();
      toast('Task created.');
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
    }
  });
}

function setupFilters() {
  document.querySelectorAll('.seg').forEach((el) => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
      el.classList.add('active');
      state.filter = el.dataset.filter;
      render();
    });
  });
}

function setupCopy() {
  $('copy-weekly').addEventListener('click', async () => {
    const s = state.summary;
    if (!s) return;
    const text = [
      '📊 Weekly report',
      `Completion: ${s.completionRate}%`,
      `Done: ${s.done} / ${s.total}`,
      `Open: ${s.open} · Overdue: ${s.overdue}`,
      '',
      ...s.byAssignee.map((p) => `• ${p.assignee}: ${p.done}/${p.total}`)
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Weekly summary copied — paste it in your team chat.');
    } catch {
      toast('Clipboard is unavailable. Select the text manually.');
    }
  });
}

// AI is optional. Hide the card unless the server has AI_ENABLED=true, so
// self-hosters without Pi/Ollama never see a broken button.
async function setupAI() {
  try {
    const res = await fetch('/api/ai/status');
    const status = await res.json();
    if (!status.enabled) return;
    $('ai-card').hidden = false;
  } catch {
    return;
  }

  const button = $('ai-review');
  const output = $('ai-output');
  const error = $('ai-error');

  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Generating…';
    output.hidden = true;
    error.hidden = true;
    try {
      const res = await fetch('/api/ai/weekly-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'AI request failed');
      output.textContent = body.text;
      output.hidden = false;
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = 'Generate weekly review';
    }
  });
}

async function setupAuth() {
  const response = await fetch('/api/auth/me');
  if (response.status === 401) {
    window.location.replace('/login.html');
    return false;
  }
  if (!response.ok) return false;
  const data = await response.json();
  $('current-user').textContent = data.user.name || data.user.email;
  const currentTeam = data.teams.find((team) => team.id === data.tenantId);
  if (currentTeam?.role !== 'owner') $('invite').hidden = true;
  const select = $('team-select');
  select.innerHTML = data.teams
    .map(
      (team) =>
        `<option value="${team.id}"${team.id === data.tenantId ? ' selected' : ''}>${team.name}</option>`
    )
    .join('');
  select.addEventListener('change', async () => {
    await fetch('/api/auth/switch-team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: select.value })
    });
    window.location.reload();
  });
  $('new-team').addEventListener('click', async () => {
    const name = window.prompt('New team name');
    if (!name) return;
    const created = await fetch('/api/teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (!created.ok) return;
    const { team } = await created.json();
    await fetch('/api/auth/switch-team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: team.id })
    });
    window.location.reload();
  });
  $('invite').addEventListener('click', async () => {
    const email = window.prompt('Email to invite');
    if (!email) return;
    const response = await fetch('/api/teams/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      window.alert(payload.error || 'Could not create invite');
      return;
    }
    window.prompt('Send this invite link:', payload.link);
  });
  $('logout').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login.html');
  });
  return true;
}

// Natural-language capture: AI returns a draft, never writes to the DB.
async function setupCapture() {
  try {
    const res = await fetch('/api/ai/status');
    const status = await res.json();
    if (!status.enabled) return;
    $('capture-card').hidden = false;
  } catch {
    return;
  }

  const form = $('capture-form');
  const input = $('capture-text');
  const result = $('capture-result');
  const error = $('capture-error');
  let draftDue = null;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    $('capture-draft').disabled = true;
    $('capture-draft').textContent = 'Drafting…';
    error.hidden = true;
    try {
      const res = await fetch('/api/ai/task-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'AI capture failed');
      $('capture-title').value = body.draft.title || '';
      $('capture-assignee').value = body.draft.assignee || '';
      draftDue = body.draft.dueAt;
      $('capture-due').value = isoToLocalInput(draftDue);
      $('capture-confidence').textContent = `confidence ${Math.round((body.draft.confidence || 0) * 100)}%`;
      result.hidden = false;
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      $('capture-draft').disabled = false;
      $('capture-draft').textContent = 'Draft';
    }
  });

  $('capture-discard').addEventListener('click', () => {
    result.hidden = true;
    input.value = '';
  });

  $('capture-save').addEventListener('click', async () => {
    const title = $('capture-title').value.trim();
    if (!title) {
      error.textContent = 'Title is required';
      error.hidden = false;
      return;
    }
    const dueInput = $('capture-due').value;
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          assignee: $('capture-assignee').value.trim() || undefined,
          dueAt: dueInput ? new Date(dueInput).toISOString() : undefined
        })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not create task');
      result.hidden = true;
      input.value = '';
      await load();
      toast('Task created from AI draft.');
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  });
}

setupDate();
setupDialog();
setupFilters();
setupCopy();
setupAI();
setupCapture();
setupAuth().then((ok) => {
  if (ok) load();
});
setInterval(load, 30000);
