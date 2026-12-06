const $ = (id) => document.getElementById(id);
const next = (() => {
  const value = new URLSearchParams(window.location.search).get('next');
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
})();

async function request(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Request failed');
  return payload;
}

function showError(error) {
  $('auth-error').textContent = error.message;
  $('auth-error').hidden = false;
}

async function alreadySignedIn() {
  try {
    const response = await fetch('/api/auth/me');
    if (response.ok) window.location.replace(next);
  } catch {
    // Show the form when unauthenticated.
  }
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('auth-error').hidden = true;
  try {
    await request('/api/auth/login', {
      email: $('login-email').value,
      password: $('login-password').value
    });
    window.location.replace(next);
  } catch (error) {
    showError(error);
  }
});

$('register-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('auth-error').hidden = true;
  try {
    await request('/api/auth/register', {
      name: $('reg-name').value,
      teamName: $('reg-team').value,
      email: $('reg-email').value,
      password: $('reg-password').value
    });
    window.location.replace(next);
  } catch (error) {
    showError(error);
  }
});

document.querySelectorAll('[data-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    const isLogin = button.dataset.tab === 'login';
    $('login-form').hidden = !isLogin;
    $('register-form').hidden = isLogin;
    $('auth-title').textContent = isLogin ? 'Welcome back' : 'Create your team';
    $('auth-error').hidden = true;
  });
});

alreadySignedIn();
