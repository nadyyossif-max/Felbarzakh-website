// js/verify-guard.js
// One place that makes an unconfirmed email visible, on every page.
//
// Two jobs:
//   1. show the banner on pages that never had one (majlis.html has its own),
//   2. when the server refuses a write with needs_verification, show the banner
//      instead of leaving the member with a generic error.
(function () {
  'use strict';
  var ID = 'verify-guard-banner';

  function show() {
    if (document.getElementById('verify-banner')) return; // the page has its own
    if (document.getElementById(ID)) return;
    var el = document.createElement('div');
    el.id = ID;
    el.setAttribute('dir', 'rtl');
    el.style.cssText = 'position:sticky;top:0;z-index:9999;background:#2a2118;color:#f3e6c8;' +
      'border-bottom:1px solid #6b5a3a;padding:10px 16px;text-align:center;' +
      'font:14px/1.7 system-ui,"Segoe UI",Tahoma,sans-serif;';
    el.innerHTML = 'أكد بريدك الأول — مش هتقدر تكتب أو تعلّق قبل كده. ' +
      '<a href="/verify" style="color:#ffd479;text-decoration:underline;font-weight:600;">أكّد بريدك من هنا</a>';
    if (document.body) document.body.insertBefore(el, document.body.firstChild);
  }
  window.showVerifyBanner = show;

  // 1. from the session
  try {
    fetch('/api/community/session', { credentials: 'include', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.user && d.user.email_verified === 0) show(); })
      .catch(function () {});
  } catch (e) { /* nothing to do */ }

  // 2. from any refused write
  if (window.fetch && !window.fetch.__verifyGuarded) {
    var orig = window.fetch;
    var guarded = function () {
      return orig.apply(this, arguments).then(function (res) {
        if (res && res.status === 403) {
          try {
            res.clone().json().then(function (d) {
              if (!d || !d.needs_verification) return;
              show();
              var el = document.getElementById(ID) || document.getElementById('verify-banner');
              if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
            }).catch(function () {});
          } catch (e) { /* body already read */ }
        }
        return res;
      });
    };
    guarded.__verifyGuarded = true;
    window.fetch = guarded;
  }
})();
