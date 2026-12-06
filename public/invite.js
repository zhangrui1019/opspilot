const token = new URLSearchParams(window.location.search).get('token');
const $ = (id) => document.getElementById(id);

if (!token) {
  $('error').textContent = 'Missing invite token.';
  $('error').hidden = false;
  $('accept').disabled = true;
}

const me = await fetch('/api/auth/me');
if (!me.ok) {
  const next = encodeURIComponent(`/invite.html?token=${token || ''}`);
  window.location.replace(`/login.html?next=${next}`);
}

$('accept').addEventListener('click', async () => {
  $('accept').disabled = true;
  $('accept').textContent = 'Joining…';
  $('error').hidden = true;
  try {
    const response = await fetch('/api/teams/invites/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Could not accept invite');
    window.location.replace('/');
  } catch (error) {
    $('error').textContent = error.message;
    $('error').hidden = false;
    $('accept').disabled = false;
    $('accept').textContent = 'Accept invite';
  }
});
