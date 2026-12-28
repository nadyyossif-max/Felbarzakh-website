(function(){
  const API = '/api/community';
  const titleEl = document.getElementById('page-title');
  const ledeEl = document.getElementById('page-lede');
  const footEl = document.getElementById('page-foot');
  const form = document.getElementById('verify-form');
  const msg = document.getElementById('form-msg');
  const btn = document.getElementById('submit-btn');
  const resendBtn = document.getElementById('resend-btn');
  const codeInput = document.getElementById('code');

  function say(text, kind){
    msg.className = 'msg' + (kind ? ' ' + kind : '');
    msg.textContent = text || '';
  }

  function needLogin(){
    titleEl.textContent = 'محتاج تسجل دخول';
    ledeEl.innerHTML = 'الصفحة دي لتأكيد بريدك بعد ما تسجل دخول. سجّل دخول الأول وبعدها ارجع هنا.';
    form.classList.add('hidden');
    footEl.innerHTML = '<a href="/majlis">→ تسجيل الدخول من مجلس البرزخ</a>';
  }

  function already(){
    titleEl.textContent = 'بريدك متأكد ✓';
    ledeEl.innerHTML = 'حسابك جاهز، وتقدر تكتب وتعلّق في المجلس عادي.';
    form.classList.add('hidden');
    footEl.innerHTML = '<a href="/majlis">→ رجوع لمجلس البرزخ</a>';
  }

  fetch(API + '/session', { credentials: 'include' })
    .then(r => r.json())
    .then(data => {
      const user = data && data.user;
      if(!user){ needLogin(); return; }
      if(user.email_verified){ already(); return; }
      titleEl.textContent = 'فاضل خطوة واحدة';
      ledeEl.textContent = 'بعتنالك كود 6 أرقام على ' + (user.email || 'بريدك') + '. ' +
        'حطه هنا وهيبقى تقدر تكتب وتعلّق في المجلس. الكود صالح ربع ساعة.';
      form.classList.remove('hidden');
      const spamHint = document.getElementById('spam-hint');
      if(spamHint) spamHint.hidden = false;
      codeInput.focus();
    })
    .catch(() => needLogin());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = codeInput.value.replace(/\D/g, '');
    if(code.length !== 6){ say('الكود 6 أرقام.', 'error'); return; }

    btn.disabled = true;
    btn.textContent = 'بنأكد...';
    try{
      const res = await fetch(API + '/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        say(data.error || 'الكود مش صح، جرّب تاني.', 'error');
        if(data.expired) resendBtn.textContent = 'ابعت كود جديد';
        btn.disabled = false;
        btn.textContent = 'تأكيد البريد';
        return;
      }
      already();
    }catch(err){
      say('مش قادرين نوصل للسيرفر، جرّب تاني.', 'error');
      btn.disabled = false;
      btn.textContent = 'تأكيد البريد';
    }
  });

  resendBtn.addEventListener('click', async () => {
    resendBtn.disabled = true;
    const label = resendBtn.textContent;
    resendBtn.textContent = 'بنبعت...';
    say('');
    try{
      const res = await fetch(API + '/verify-email/resend', { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        say(data.error || 'مقدرناش نبعت الكود دلوقتي.', 'error');
      } else {
        say('بعتنالك كود جديد على بريدك.', 'ok');
      }
    }catch(err){
      say('مش قادرين نوصل للسيرفر، جرّب تاني.', 'error');
    }finally{
      resendBtn.disabled = false;
      resendBtn.textContent = label;
    }
  });
})();
