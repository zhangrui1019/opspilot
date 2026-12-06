const $ = (id) => document.getElementById(id);

const meResponse = await fetch('/api/auth/me');
if (!meResponse.ok) {
  window.location.replace(`/login.html?next=${encodeURIComponent('/team.html')}`);
}
const me = await meResponse.json();
const currentTeam = me.teams.find((team) => team.id === me.tenantId);
$('team-name').textContent = currentTeam?.name || 'Team';

async function loadMembers() {
  const response = await fetch('/api/teams/members');
  const { members } = await response.json();
  const isOwner = currentTeam?.role === 'owner';
  if (isOwner) {
    $('invite-card').hidden = false;
    $('pending-card').hidden = false;
  }
  $('members').innerHTML = members
    .map((member) => {
      const self = member.userId === me.user.id;
      const canRemove = isOwner && !self && member.role !== 'owner';
      const canTransfer = isOwner && !self && member.role === 'member';
      return `
        <div class="member-row">
          <div class="member-main">
            <b>${escapeHtml(member.name)}${self ? ' (you)' : ''}</b>
            <span>${escapeHtml(member.email)}</span>
          </div>
          <span class="role ${member.role === 'owner' ? 'owner' : ''}">${member.role}</span>
          ${canTransfer ? `<button class="btn ghost" data-transfer="${member.userId}">Make owner</button>` : ''}
          ${canRemove ? `<button class="btn ghost" data-remove="${member.userId}">Remove</button>` : ''}
        </div>`;
    })
    .join('');

  document.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Remove this member from the team?')) return;
      await fetch(`/api/teams/members/${button.dataset.remove}`, { method: 'DELETE' });
      await loadMembers();
    });
  });
  document.querySelectorAll('[data-transfer]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Make this member the team owner? You will become a member.')) return;
      await fetch('/api/teams/transfer-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: button.dataset.transfer })
      });
      window.location.reload();
    });
  });
}

async function loadPending() {
  if (currentTeam?.role !== 'owner') return;
  try {
    const response = await fetch('/api/teams/invites');
    if (!response.ok) return;
    const { invites } = await response.json();
    if (!invites.length) {
      $('pending').innerHTML = '<p class="brief-empty">No pending invites.</p>';
      return;
    }
    $('pending').innerHTML = invites
      .map(
        (invite) => `
        <div class="invite-row">
          <div class="member-main"><b>${escapeHtml(invite.email)}</b><span>expires ${new Date(invite.expiresAt).toLocaleString()}</span></div>
          <button class="btn ghost" data-revoke="${invite.id}">Revoke</button>
        </div>`
      )
      .join('');
    document.querySelectorAll('[data-revoke]').forEach((button) => {
      button.addEventListener('click', async () => {
        await fetch(`/api/teams/invites/${button.dataset.revoke}`, { method: 'DELETE' });
        await loadPending();
      });
    });
  } catch {
    // Pending invites are optional; members do not see them.
  }
}

$('invite-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('invite-error').hidden = true;
  try {
    const response = await fetch('/api/teams/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('invite-email').value })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not create invite');
    $('invite-link').value = payload.link;
    $('invite-link').hidden = false;
    $('invite-email').value = '';
    await loadPending();
  } catch (error) {
    $('invite-error').textContent = error.message;
    $('invite-error').hidden = false;
  }
});

$('invite-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('invite-link').value);
  } catch {
    $('invite-link').select();
  }
});

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

await loadMembers();
await loadPending();
