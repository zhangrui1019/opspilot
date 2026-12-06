const $ = (id) => document.getElementById(id);

const me = await fetch('/api/auth/me');
if (!me.ok) window.location.replace('/login.html');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function loadSettings() {
  const res = await fetch('/api/briefs/settings');
  const { settings } = await res.json();
  $('frequency').value = settings.frequency;
  $('max-items').value = settings.maxItems;
  $('time-1').value = settings.times[0] || '08:30';
  $('time-2').value = settings.times[1] || '18:30';
}

async function loadSources() {
  const res = await fetch('/api/briefs/sources');
  const { sources } = await res.json();
  const box = $('sources');
  if (!sources.length) {
    box.innerHTML = '<p class="brief-empty">No sources yet.</p>';
    return;
  }
  box.innerHTML = sources
    .map(
      (source) => `
      <div class="source-row">
        <span>
          <a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">${escapeHtml(source.name)}</a>
          ${source.lastError ? `<div class="err">${escapeHtml(source.lastError)}</div>` : ''}
        </span>
        <button class="btn ghost" data-delete="${source.id}" type="button">Remove</button>
      </div>`
    )
    .join('');
  box.querySelectorAll('[data-delete]').forEach((button) => {
    button.addEventListener('click', async () => {
      await fetch(`/api/briefs/sources/${button.dataset.delete}`, { method: 'DELETE' });
      await loadSources();
    });
  });
}

function renderBrief(brief) {
  const items = brief?.content?.items || [];
  const errors = brief?.content?.sourceErrors || [];
  $('brief-date').textContent = brief
    ? `${brief.briefDate} · generated ${new Date(brief.generatedAt).toLocaleString()}`
    : 'No brief yet.';
  if (!items.length) {
    $('brief-items').innerHTML = '<p class="brief-empty">No items yet. Add a source, then generate.</p>';
    return;
  }
  $('brief-items').innerHTML = items
    .map(
      (item) => `
      <article class="item">
        <h3><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a></h3>
        <div class="meta">${escapeHtml(item.source)} · ${item.publishedAt ? new Date(item.publishedAt).toLocaleString() : 'undated'}</div>
        <p>${escapeHtml(item.summary || '')}</p>
        ${item.why ? `<p class="why"><b>Why it matters:</b> ${escapeHtml(item.why)}</p>` : ''}
        ${item.action ? `<p class="action"><b>Suggested action:</b> ${escapeHtml(item.action)}</p>` : ''}
      </article>`
    )
    .join('');
  if (errors.length) {
    $('brief-error').textContent = `${errors.length} source(s) failed; see source list.`;
    $('brief-error').hidden = false;
  }
}

async function loadLatest() {
  const res = await fetch('/api/briefs/latest');
  const { brief } = await res.json();
  renderBrief(brief);
}

$('save-settings').addEventListener('click', async () => {
  $('settings-error').hidden = true;
  const frequency = $('frequency').value;
  const times = [$('time-1').value, $('time-2').value].filter(Boolean);
  try {
    const res = await fetch('/api/briefs/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frequency, times, maxItems: Number($('max-items').value) })
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Could not save');
    await loadSettings();
  } catch (error) {
    $('settings-error').textContent = error.message;
    $('settings-error').hidden = false;
  }
});

$('source-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('source-error').hidden = true;
  try {
    const res = await fetch('/api/briefs/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('source-name').value,
        url: $('source-url').value,
        type: $('source-type').value
      })
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Could not add source');
    $('source-name').value = '';
    $('source-url').value = '';
    await loadSources();
  } catch (error) {
    $('source-error').textContent = error.message;
    $('source-error').hidden = false;
  }
});

$('generate').addEventListener('click', async () => {
  $('generate').disabled = true;
  $('generate').textContent = 'Generating…';
  $('brief-error').hidden = true;
  try {
    const res = await fetch('/api/briefs/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not generate brief');
    renderBrief(body);
    await loadSources();
  } catch (error) {
    $('brief-error').textContent = error.message;
    $('brief-error').hidden = false;
  } finally {
    $('generate').disabled = false;
    $('generate').textContent = 'Generate now';
  }
});

$('push').addEventListener('click', async () => {
  $('push').disabled = true;
  $('brief-error').hidden = true;
  try {
    const res = await fetch('/api/briefs/push-latest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not push brief');
    renderBrief(body.brief);
  } catch (error) {
    $('brief-error').textContent = error.message;
    $('brief-error').hidden = false;
  } finally {
    $('push').disabled = false;
  }
});

await Promise.all([loadSettings(), loadSources(), loadLatest()]);
