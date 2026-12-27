document.getElementById('year').textContent = new Date().getFullYear();

(function(){
  const navEl = document.querySelector('nav');
  const onScroll = () => navEl.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

(function(){
  const items = document.querySelectorAll('.reveal');
  if(!items.length) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if(entry.isIntersecting){ entry.target.classList.add('in-view'); io.unobserve(entry.target); }
    });
  }, { threshold: .1, rootMargin: '0px 0px -50px 0px' });
  items.forEach(el => io.observe(el));
})();
