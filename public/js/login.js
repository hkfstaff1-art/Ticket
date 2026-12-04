'use strict';
passwordToggles();
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  const btn = document.getElementById('go');
  err.classList.add('hidden');
  btn.disabled = true;
  try {
    const r = await api('/api/login', {
      method: 'POST',
      body: { username: document.getElementById('u').value, password: document.getElementById('p').value },
    });
    location.href = r.role === 'agent' ? '/scan' : '/app';
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove('hidden');
    document.getElementById('p').value = '';
    btn.disabled = false;
  }
});
