// =====================================================================
// 登录 / 注册（3 步 + 邮箱验证） / 找回密码 / 设置新密码 —— 弹窗形式
// =====================================================================
(function () {
  const { $, t, hint, mark, debounce, busy, db, PAGE_URL } = Core;
  let recovering = location.hash.includes('type=recovery');
  let currentUser = null;
  const listeners = [];

  function zh(msg) {
    if (/Invalid login credentials/i.test(msg)) return t('e.badLogin');
    if (/Email not confirmed/i.test(msg)) return t('e.notConfirmed');
    if (/already registered/i.test(msg)) return t('e.registered');
    if (/Database error saving new user/i.test(msg)) return t('e.dbError');
    if (/NICK_TAKEN/.test(msg)) return t('e.nickTaken');
    if (/PHONE_TAKEN/.test(msg)) return t('e.phoneTaken');
    if (/BAD_INPUT/.test(msg)) return t('e.badInput');
    if (/rate limit|security purposes/i.test(msg)) return t('e.rate');
    if (/expired|invalid.*token|token.*invalid|otp/i.test(msg)) return t('e.otp');
    if (/Signups not allowed/i.test(msg)) return t('e.signupOff');
    if (/valid email|invalid format/i.test(msg)) return t('e.emailFmt');
    if (/should be different/i.test(msg)) return t('e.samePw');
    if (/weak|at least/i.test(msg)) return t('e.weakPw');
    return msg;
  }

  // ---------- 弹窗 ----------
  const VIEWS = ['loginView', 'signupView', 'forgotView', 'resetView'];
  function view(name) {
    VIEWS.forEach(v => $(v).classList.toggle('hidden', v !== name));
    ['loginMsg', 'signupMsg', 'forgotMsg', 'resetMsg'].forEach(m => hint($(m), ''));
    $('errForgot').classList.add('hidden');
    if (name === 'signupView') goStep(1);
    if (name === 'forgotView' && !$('forgotEmail').value) $('forgotEmail').value = $('loginEmail').value;
  }
  function open(name) { $('authModal').classList.remove('hidden'); view(name || 'loginView'); }
  function close() { $('authModal').classList.add('hidden'); }
  $('closeAuth').onclick = close;
  $('authModal').addEventListener('mousedown', e => { if (e.target.id === 'authModal') close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('authModal').classList.contains('hidden')) close(); });
  $('openLogin').onclick = () => open('loginView');
  $('openSignup').onclick = () => open('signupView');
  $('toSignup').onclick = () => view('signupView');
  $('toLogin').onclick = () => view('loginView');
  $('toForgot').onclick = () => view('forgotView');
  $('errForgot').onclick = () => view('forgotView');
  $('forgotBack').onclick = () => view('loginView');
  document.querySelectorAll('.eye').forEach(b => b.onclick = () => {
    const i = $(b.dataset.for); i.type = i.type === 'password' ? 'text' : 'password';
  });

  // ---------- 登录 ----------
  $('loginBtn').onclick = () => busy($('loginBtn'), t('auth.loggingIn'), async () => {
    const email = $('loginEmail').value.trim(), password = $('loginPw').value;
    if (!email || !password) return hint($('loginMsg'), t('v.fillEmailPw'), 'err');
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) {
      hint($('loginMsg'), '❌ ' + zh(error.message), 'err');
      if (/Invalid login credentials/i.test(error.message)) $('errForgot').classList.remove('hidden');
    }
  });
  $('loginPw').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });

  // ---------- 找回密码 ----------
  $('forgotBtn').onclick = () => busy($('forgotBtn'), t('auth.sending'), async () => {
    const email = $('forgotEmail').value.trim();
    if (!email) return hint($('forgotMsg'), t('v.fillEmail'), 'err');
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: PAGE_URL });
    if (error) return hint($('forgotMsg'), '❌ ' + zh(error.message), 'err');
    hint($('forgotMsg'), t('m.resetSent'), 'ok');
  });

  // ================= 注册 =================
  function goStep(n) {
    [1, 2, 3].forEach(i => { $('step' + i).classList.toggle('hidden', i !== n); $('sp' + i).classList.toggle('on', i <= n); });
    hint($('signupMsg'), '');
  }

  // ----- 第 1 步：邮箱 + 手机号 -----
  const ok1 = { email: false, phone: false };
  const refresh1 = () => { $('next1').disabled = !(ok1.email && ok1.phone); };
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  async function checkEmail() {
    if (emailVerified) return;
    const i = $('suEmail'), v = i.value.trim(), h = $('suEmailHint');
    ok1.email = false; refresh1();
    if (!v) { mark(i); return hint(h, ''); }
    if (!EMAIL_RE.test(v)) { mark(i, 'bad'); return hint(h, t('v.emailFmt'), 'err'); }
    hint(h, t('v.checking'));
    const { data, error } = await db.rpc('email_available', { addr: v });
    if (v !== i.value.trim()) return;
    if (error) { mark(i, 'bad'); return hint(h, t('v.cantCheck') + error.message, 'err'); }
    if (!data) { mark(i, 'bad'); return hint(h, t('v.emailUsed'), 'err'); }
    mark(i, 'good'); hint(h, t('v.ok'), 'ok'); ok1.email = true; refresh1();
  }
  function normPhone(v) {
    let d = v.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/＋/g, '+').replace(/[\s\-()（）ー－‐]/g, '');
    if (d.startsWith('+81')) d = '0' + d.slice(3);
    return d;
  }
  async function checkPhone() {
    const i = $('suPhone'), raw = i.value.trim(), h = $('suPhoneHint'), d = normPhone(raw);
    ok1.phone = false; refresh1();
    if (!raw) { mark(i); return hint(h, ''); }
    if (!/^0\d{9,10}$/.test(d)) { mark(i, 'bad'); return hint(h, t('v.phoneFmt'), 'err'); }
    hint(h, t('v.checking'));
    const { data, error } = await db.rpc('phone_available', { num: d });
    if (d !== normPhone(i.value.trim())) return;
    if (error) { mark(i, 'bad'); return hint(h, t('v.cantCheck') + error.message, 'err'); }
    if (!data) { mark(i, 'bad'); return hint(h, t('v.phoneUsed'), 'err'); }
    mark(i, 'good'); hint(h, t('v.ok'), 'ok'); ok1.phone = true; refresh1();
  }
  $('suEmail').addEventListener('input', debounce(checkEmail, 450));
  $('suPhone').addEventListener('input', debounce(checkPhone, 450));

  // ----- 邮箱验证 -----
  let emailVerified = false, cooldownTimer = null;
  function setNext1Label() { $('next1').textContent = emailVerified ? t('auth.next') : t('auth.sendCode'); }
  function startCooldown(sec) {
    clearInterval(cooldownTimer);
    const b = $('resendBtn'); b.disabled = true;
    const tick = () => { b.textContent = t('auth.resendIn', { s: sec }); if (sec-- <= 0) { clearInterval(cooldownTimer); b.disabled = false; b.textContent = t('auth.resend'); } };
    tick(); cooldownTimer = setInterval(tick, 1000);
  }
  async function sendCode(btn) {
    const email = $('suEmail').value.trim();
    return busy(btn, t('auth.sending'), async () => {
      const { error } = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: PAGE_URL } });
      if (error) {
        const m = /after (\d+) seconds/.exec(error.message); if (m) startCooldown(+m[1]);
        return hint($('signupMsg'), '❌ ' + zh(error.message), 'err');
      }
      hint($('signupMsg'), '');
      $('otpNote').innerHTML = t('auth.otpNote', { email: Core.esc(email) });
      $('suEmail').disabled = true; $('suPhone').disabled = true;
      $('next1').classList.add('hidden'); $('otpBox').classList.remove('hidden');
      $('otp').value = ''; $('verifyBtn').disabled = true; hint($('otpHint'), '');
      setTimeout(() => $('otp').focus(), 0);
      startCooldown(60);
    });
  }
  function setVerified(email) {
    emailVerified = true;
    $('suEmail').value = email; $('suEmail').disabled = true; mark($('suEmail'), 'good');
    hint($('suEmailHint'), t('auth.verified'), 'ok');
    $('changeEmail2').classList.remove('hidden');
    $('suPhone').disabled = false; ok1.email = true;
    $('otpBox').classList.add('hidden'); $('next1').classList.remove('hidden'); setNext1Label(); refresh1();
  }
  async function resetEmail() {
    if (currentUser) await db.auth.signOut();
    emailVerified = false; clearInterval(cooldownTimer);
    $('suEmail').disabled = false; $('suPhone').disabled = false;
    $('changeEmail2').classList.add('hidden'); $('otpBox').classList.add('hidden');
    $('next1').classList.remove('hidden'); setNext1Label(); hint($('signupMsg'), ''); checkEmail();
  }
  $('next1').onclick = () => emailVerified ? goStep(2) : sendCode($('next1'));
  $('resendBtn').onclick = () => sendCode($('resendBtn'));
  $('changeEmail').onclick = resetEmail;
  $('changeEmail2').onclick = resetEmail;
  $('otp').addEventListener('input', () => {
    const v = $('otp').value.replace(/\D/g, ''); $('otp').value = v;
    $('verifyBtn').disabled = v.length < 6; hint($('otpHint'), ''); mark($('otp'));
  });
  $('otp').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('verifyBtn').disabled) $('verifyBtn').click(); });
  $('verifyBtn').onclick = () => busy($('verifyBtn'), t('auth.verifying'), async () => {
    const email = $('suEmail').value.trim();
    const { error } = await db.auth.verifyOtp({ email, token: $('otp').value.trim(), type: 'email' });
    if (error) { mark($('otp'), 'bad'); return hint($('otpHint'), '❌ ' + zh(error.message), 'err'); }
    setVerified(email); goStep(2);
  });

  // ----- 第 2 步 -----
  const ok2 = { company: false, name: false, kana: false, nick: false };
  const refresh2 = () => { $('next2').disabled = !(ok2.company && ok2.name && ok2.kana && ok2.nick); };
  function checkCompany() {
    const i = $('company'), v = i.value.trim(), h = $('companyHint');
    ok2.company = v.length >= 1;
    if (!v) { mark(i, i.dataset.touched ? 'bad' : null); hint(h, i.dataset.touched ? t('v.company') : '', 'err'); }
    else { mark(i, 'good'); hint(h, ''); }
    refresh2();
  }
  function checkName() {
    const l = $('lastName'), f = $('firstName');
    ok2.name = !!(l.value.trim() && f.value.trim());
    [l, f].forEach(i => mark(i, i.value.trim() ? 'good' : (i.dataset.touched ? 'bad' : null)));
    hint($('nameHint'), !ok2.name && (l.dataset.touched || f.dataset.touched) ? t('v.name') : '', 'err');
    refresh2();
  }
  const toKata = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const KANA_RE = /^[ァ-ヺー・\s　]+$/;
  function checkKana() {
    const l = $('lastKana'), f = $('firstKana'), h = $('kanaHint');
    [l, f].forEach(i => { const k = toKata(i.value); if (k !== i.value) i.value = k; });
    const bad = [l, f].filter(i => i.value.trim() && !KANA_RE.test(i.value.trim()));
    [l, f].forEach(i => mark(i, !i.value.trim() ? (i.dataset.touched ? 'bad' : null) : (bad.includes(i) ? 'bad' : 'good')));
    ok2.kana = !!(l.value.trim() && f.value.trim() && !bad.length);
    if (bad.length) hint(h, t('v.kanaFmt'), 'err');
    else if (!ok2.kana && (l.dataset.touched || f.dataset.touched)) hint(h, t('v.kanaReq'), 'err');
    else hint(h, '');
    refresh2();
  }
  async function checkNick() {
    const i = $('nick'), v = i.value.trim(), h = $('nickHint');
    ok2.nick = false; refresh2();
    if (!v) { mark(i); return hint(h, ''); }
    if (v.length < 2) { mark(i, 'bad'); return hint(h, t('v.nickShort'), 'err'); }
    hint(h, t('v.checking'));
    const { data, error } = await db.rpc('nickname_available', { name: v });
    if (v !== i.value.trim()) return;
    if (error) { mark(i, 'bad'); return hint(h, t('v.cantCheck') + error.message, 'err'); }
    if (!data) { mark(i, 'bad'); return hint(h, t('v.nickUsed'), 'err'); }
    mark(i, 'good'); hint(h, t('v.ok'), 'ok'); ok2.nick = true; refresh2();
  }
  const onBlur = { company: checkCompany, lastName: checkName, firstName: checkName, lastKana: checkKana, firstKana: checkKana };
  Object.keys(onBlur).forEach(id => $(id).addEventListener('blur', () => { $(id).dataset.touched = 1; onBlur[id](); }));
  $('company').addEventListener('input', checkCompany);
  $('lastName').addEventListener('input', checkName);
  $('firstName').addEventListener('input', checkName);
  ['lastKana', 'firstKana'].forEach(id => {
    $(id).addEventListener('compositionend', checkKana);
    $(id).addEventListener('input', e => { if (!e.isComposing) checkKana(); });
  });
  $('nick').addEventListener('input', debounce(checkNick, 450));
  $('back2').onclick = () => goStep(1);
  $('next2').onclick = () => goStep(3);

  // ----- 第 3 步：密码 -----
  function pwInfo(pw) {
    const r = { len: pw.length >= 8, letter: /[A-Za-z]/.test(pw), digit: /\d/.test(pw), extra: (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) || /[^A-Za-z0-9]/.test(pw) };
    const valid = r.len && r.letter && r.digit;
    const score = [r.len, r.letter, r.digit, r.extra, pw.length >= 12].filter(Boolean).length;
    let label = '', color = '#e5e7eb', width = 0;
    if (pw) {
      if (!valid) { label = t('v.weak'); color = '#dc2626'; width = 25; }
      else if (score <= 3) { label = t('v.fair'); color = '#f59e0b'; width = 55; }
      else if (score === 4) { label = t('v.good'); color = '#22a06b'; width = 80; }
      else { label = t('v.strong'); color = '#15803d'; width = 100; }
    }
    return { r, valid, label, color, width };
  }
  function bindPw(pw, pw2, bar, h1, h2, btn, withRules) {
    const f = () => {
      const p = pwInfo(pw.value);
      if (withRules) ['len', 'letter', 'digit', 'extra'].forEach((k, i) => $('r' + (i + 1)).classList.toggle('ok', p.r[k]));
      bar.style.width = p.width + '%'; bar.style.background = p.color;
      hint(h1, pw.value ? t('v.pwStrength') + p.label + (p.valid ? '' : t('v.pwRule')) : '', pw.value ? (p.valid ? 'ok' : 'err') : '');
      mark(pw, pw.value ? (p.valid ? 'good' : 'bad') : null);
      const same = pw.value === pw2.value;
      if (!pw2.value) { hint(h2, ''); mark(pw2); }
      else { hint(h2, same ? t('v.pwSame') : t('v.pwDiff'), same ? 'ok' : 'err'); mark(pw2, same ? 'good' : 'bad'); }
      btn.disabled = !(p.valid && pw2.value && same);
    };
    pw.addEventListener('input', f); pw2.addEventListener('input', f);
  }
  bindPw($('pw'), $('pw2'), $('pwBar'), $('pwHint'), $('pw2Hint'), $('signupBtn'), true);
  bindPw($('newPw'), $('newPw2'), $('newPwBar'), $('newPwHint'), $('newPw2Hint'), $('resetBtn'), false);
  $('back3').onclick = () => goStep(2);

  $('signupBtn').onclick = () => busy($('signupBtn'), t('auth.finishing'), async () => {
    if (!currentUser) { goStep(1); return hint($('signupMsg'), t('m.verifyFirst'), 'err'); }
    const meta = {
      nickname: $('nick').value.trim(), company_name: $('company').value.trim(),
      last_name: $('lastName').value.trim(), first_name: $('firstName').value.trim(),
      last_name_kana: $('lastKana').value.trim(), first_name_kana: $('firstKana').value.trim(),
      phone: normPhone($('suPhone').value.trim())
    };
    const { error: e1 } = await db.rpc('complete_profile', {
      p_company: meta.company_name, p_last: meta.last_name, p_first: meta.first_name,
      p_last_kana: meta.last_name_kana, p_first_kana: meta.first_name_kana, p_phone: meta.phone, p_nickname: meta.nickname
    });
    if (e1) return hint($('signupMsg'), '❌ ' + zh(e1.message), 'err');
    const { error: e2 } = await db.auth.updateUser({ password: $('pw').value, data: { ...meta, signup_done: true } });
    if (e2) return hint($('signupMsg'), '❌ ' + zh(e2.message), 'err');
    hint($('signupMsg'), t('m.signupDone'), 'ok');
    const { data } = await db.auth.getUser();
    if (data && data.user) { currentUser = data.user; render(); }
  });
  $('pw2').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('signupBtn').disabled) $('signupBtn').click(); });

  // ---------- 设置新密码 ----------
  $('resetBtn').onclick = () => busy($('resetBtn'), t('auth.saving'), async () => {
    const { error } = await db.auth.updateUser({ password: $('newPw').value });
    if (error) return hint($('resetMsg'), '❌ ' + zh(error.message), 'err');
    hint($('resetMsg'), t('m.pwSaved'), 'ok');
    setTimeout(() => { recovering = false; render(); }, 1200);
  });

  // ---------- 根据登录状态决定弹窗显示什么 ----------
  function isDone(u) { const m = (u && u.user_metadata) || {}; return !!m.nickname; }
  function render() {
    const done = isDone(currentUser);
    if (recovering && currentUser) open('resetView');
    else if (currentUser && !done) {
      // 邮箱已验证、资料没填完 → 打开注册弹窗继续
      if ($('authModal').classList.contains('hidden') || $('signupView').classList.contains('hidden')) open('signupView');
      if (!emailVerified) setVerified(currentUser.email);
    } else if (currentUser && done) {
      if (!$('authModal').classList.contains('hidden') && $('resetView').classList.contains('hidden')) setTimeout(close, 600);
    } else if (!currentUser && emailVerified) resetEmail();
    const user = currentUser && done && !recovering ? currentUser : null;
    listeners.forEach(f => f(user));
  }
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    currentUser = session ? session.user : null;
    if (!currentUser) recovering = false;
    setTimeout(render, 0);
  });
  Core.onLang(() => { setNext1Label(); });
  setNext1Label();

  window.Auth = {
    open, close,
    onChange: f => listeners.push(f),
    signOut: () => db.auth.signOut()
  };
})();
