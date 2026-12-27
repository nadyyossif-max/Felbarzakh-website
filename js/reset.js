(function(){
  const API = '/api/community';
  const token = new URLSearchParams(location.search).get('token') || '';
  const titleEl = document.getElementById('page-title');
  const ledeEl = document.getElementById('page-lede');
  const footEl = document.getElementById('page-foot');
  const form = document.getElementById('reset-form');
  const msg = document.getElementById('form-msg');
  const btn = document.getElementById('submit-btn');

  function deadLink(){
    titleEl.textContent = 'اللينك مش صالح';
    ledeEl.innerHTML = 'اللينك ده <strong>انتهت صلاحيته</strong> أو اتستخدم قبل كده. ' +
      'تقدر تعيّن كلمة مرور جديدة بنفسك: من صفحة الدخول اضغط «نسيت كلمة المرور؟» وحط بريدك.';
    form.classList.add('hidden');
    footEl.innerHTML = '<a href="/majlis">→ رجوع لمجلس البرزخ</a>';
  }

  if(!token){ deadLink(); return; }

  fetch(API + '/password/reset?token=' + encodeURIComponent(token), { credentials: 'include' })
    .then(r => r.json())
    .then(data => {
      if(!data || !data.valid){ deadLink(); return; }
      titleEl.textContent = 'كلمة مرور جديدة';
      ledeEl.textContent = 'أهلًا ' + (data.username || '') + '. حط كلمة المرور الجديدة، ' +
        'ولما تحفظها كل الأجهزة اللي داخلة بحسابك هتخرج وهتحتاج تسجل دخول من جديد.';
      form.classList.remove('hidden');
      document.getElementById('new-password').focus();
    })
    .catch(() => deadLink());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('new-password').value;
    const p2 = document.getElementById('confirm-password').value;
    msg.className = 'msg';
    msg.textContent = '';

    if(p1.length < 8){
      msg.classList.add('error');
      msg.textContent = 'كلمة المرور لازم تكون 8 حروف على الأقل.';
      return;
    }
    if(p1 !== p2){
      msg.classList.add('error');
      msg.textContent = 'كلمتين المرور مش زي بعض.';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'بنحفظ...';
    try{
      const res = await fetch(API + '/password/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: p1 }),
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        msg.classList.add('error');
        msg.textContent = data.error || 'حصلت مشكلة، جرّب تاني.';
        btn.disabled = false;
        btn.textContent = 'حفظ كلمة المرور';
        return;
      }
      titleEl.textContent = 'تم';
      ledeEl.innerHTML = 'كلمة المرور اتغيّرت، وكل الأجهزة اللي كانت داخلة خرجت. سجّل دخول بكلمة المرور الجديدة.';
      form.classList.add('hidden');
      footEl.innerHTML = '<a href="/majlis">→ تسجيل الدخول من مجلس البرزخ</a>';
    }catch(err){
      msg.classList.add('error');
      msg.textContent = 'مش قادرين نوصل للسيرفر، جرّب تاني.';
      btn.disabled = false;
      btn.textContent = 'حفظ كلمة المرور';
    }
  });
})();
