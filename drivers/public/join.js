const $ = (id) => document.getElementById(id);
// localStorage throws in some private modes
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* nothing to keep */ } },
};
const asked = new URLSearchParams(location.search).get('lang');
let lang = STRINGS[asked] ? asked : STRINGS[store.get('lang')] ? store.get('lang') : 'ar';
let t, areas = [], wrong = '';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  if (props['aria-label']) node.setAttribute('aria-label', props['aria-label']);
  node.append(...children);
  return node;
}

function fillTowns(select) {
  const chosen = select.value;
  select.replaceChildren(el('option', { value: '', textContent: t.pickTown }), ...Object.keys(REGIONS).map((r) => {
    const group = el('optgroup', { label: REGIONS[r][lang] });
    group.append(...TOWNS.filter((x) => x.region === r).sort((a, b) => a[lang].localeCompare(b[lang], lang))
      .map((x) => el('option', { value: x.he, textContent: x[lang] })));
    return group;
  }));
  select.value = chosen;
}

function showAreas() {
  $('regions').replaceChildren(...Object.keys(REGIONS).map((r) => el('label', {}, el('input', { type: 'checkbox', checked: areas.includes(r),
    onchange(e) { areas = e.target.checked ? [...areas, r] : areas.filter((a) => a !== r); } }), REGIONS[r][lang])));
  $('area-towns').replaceChildren(...areas.filter((a) => !REGIONS[a]).map((a) => {
    const name = TOWNS.find((x) => x.he === a)[lang];
    return el('button', { type: 'button', textContent: `${name} ✕`, 'aria-label': t.removeTown(name),
      onclick() { areas = areas.filter((x) => x !== a); showAreas(); $('add-town').focus(); } });
  }));
}

// the number as the server will read it: digits only, Arabic ones too, without +972
function phoneDigits() {
  const digits = $('f-phone').value.replace(/[٠-٩۰-۹]/g, (c) => c.charCodeAt(0) & 15).replace(/\D/g, '').replace(/^972/, '0');
  return /^5\d{8}$/.test(digits) ? `0${digits}` : digits;
}
// counts while she types, in the line that is there anyway, so nothing on the page moves
function showPhoneHint() {
  const digits = phoneDigits();
  $('phone-hint').textContent = !digits ? t.phoneHint : /^(0|05.*)$/.test(digits) ? t.phoneCount(digits.length) : t.errors.phoneStart;
}
$('f-phone').oninput = showPhoneHint;
$('f-phone').onblur = () => { // in groups a wrong digit is easier to see
  const digits = phoneDigits();
  if (/^05\d{8}$/.test(digits)) $('f-phone').value = digits.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
};
function errorText(field) {
  const digits = phoneDigits();
  if (field !== 'phone') return t.errors[field];
  if (!digits) return t.errors.phoneEmpty;
  if (!digits.startsWith('05')) return t.errors.phoneStart;
  return digits.length === 10 ? t.errors.phoneMadeUp : t.errors.phoneLength(digits.length);
}

function applyLanguage() {
  t = STRINGS[lang].join;
  document.documentElement.lang = lang;
  document.title = `${t.title} · ${STRINGS[lang].brand}`;
  document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t[n.dataset.t]; });
  document.querySelector('header img').alt = STRINGS[lang].brand;
  const other = lang === 'ar' ? 'he' : 'ar';
  $('lang').textContent = STRINGS[other].langName;
  $('lang').lang = other;
  $('lang').onclick = () => { lang = other; store.set('lang', lang); applyLanguage(); };
  fillTowns($('f-home')); fillTowns($('add-town'));
  showAreas();
  showPhoneHint();
  $('error').textContent = wrong && errorText(wrong);
}

// ties the message to the field it is about, and puts it right under it
function mark(field) {
  document.querySelectorAll('[aria-invalid]').forEach((n) => {
    n.removeAttribute('aria-invalid');
    const hint = n.id.replace('f-', '') + '-hint';
    if ($(hint)) n.setAttribute('aria-describedby', hint); else n.removeAttribute('aria-describedby');
  });
  const n = field && $(`f-${field}`);
  if (!n) return $('send').before($('error'));
  if (n.tagName === 'FIELDSET') n.append($('error')); else (n.closest('label') || n).after($('error'));
  n.setAttribute('aria-invalid', 'true');
  n.setAttribute('aria-describedby', $(`${field}-hint`) ? `error ${field}-hint` : 'error');
}

function problem(field) {
  wrong = field;
  mark(field);
  $('error').textContent = errorText(field);
  $(`f-${field}`)?.focus();
  $(`f-${field}`)?.scrollIntoView({ block: 'center' });
}

$('add-town').onchange = (e) => {
  if (e.target.value && !areas.includes(e.target.value)) areas.push(e.target.value);
  e.target.value = '';
  showAreas();
};

$('form').onsubmit = async (e) => {
  e.preventDefault();
  wrong = ''; mark(''); $('error').textContent = '';
  $('send').disabled = true;
  try {
    // the server checks the fields and names the first one that is wrong
    const res = await fetch('/api/join', { method: 'POST', body: JSON.stringify({
      name: $('f-name').value, phone: $('f-phone').value, email: $('f-email').value, home: $('f-home').value, areas,
      vehicle: document.querySelector('[name=vehicle]:checked')?.value,
      consent: $('f-consent').checked, website: $('website').value }) });
    if (res.ok) {
      $('ask').hidden = true; $('thanks').hidden = false;
      $('thanks').focus(); scrollTo(0, 0);
      return;
    }
    const { error } = await res.json().catch(() => ({}));
    problem(res.status === 400 && t.errors[error] ? error : 'failed');
  } catch { problem('failed'); }
  finally { $('send').disabled = false; }
};

applyLanguage();
