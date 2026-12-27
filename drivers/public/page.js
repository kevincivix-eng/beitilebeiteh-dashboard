// For the text pages, which hold both languages: the same language choice as the rest of the site
const NAMES = { ar: ['عربي', 'من بيتي لبيتك'], he: ['עברית', 'מביתי לביתך'] };
const button = document.getElementById('lang');
let lang = new URLSearchParams(location.search).get('lang');
try { lang = NAMES[lang] ? lang : localStorage.getItem('lang'); } catch { /* private mode */ }
function show(l) {
  lang = NAMES[l] ? l : 'ar';
  const other = lang === 'ar' ? 'he' : 'ar';
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-lang]').forEach((n) => { n.hidden = n.dataset.lang !== lang; });
  document.title = `${document.querySelector(`[data-lang=${lang}] h1`).textContent} · ${NAMES[lang][1]}`;
  document.querySelector('header img').alt = NAMES[lang][1];
  button.textContent = NAMES[other][0]; button.lang = other;
  button.onclick = () => { try { localStorage.setItem('lang', other); } catch { /* not kept */ } show(other); };
}
show(lang);
