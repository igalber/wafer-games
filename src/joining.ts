import { acceptCountry, COUNTRIES, flagOf } from './countries';
import { $ } from './dom';
import { NAME_LENGTH, nameProblem, tidyName } from './names';
import { change, settings } from './settings';

/* The short form that puts a player on the World board: nickname, flag and "Count me in". It stands on the World tab and in the results; see board.ts, which does the joining. */

const countryName = new Intl.DisplayNames(['en'], { type: 'region' });
export const nameOf = (code: string) => countryName.of(code) ?? code;

/** Fills a `.country` with all flags. Returns what shows the chosen one. */
export function flagPicker(box: HTMLElement) {
  const select = box.querySelector('select')!, shown = box.querySelector('span')!;
  select.append(...COUNTRIES.map((code) => new Option(nameOf(code), code)).sort((a, b) => a.text.localeCompare(b.text, 'en')));
  return (country: string) => {
    select.value = country;
    shown.className = country ? 'flag' : '';
    shown.textContent = country ? flagOf(country) : 'Flag';
  };
}

let onName = () => {};
/** Called when a nickname or flag was entered here. */
export const whenNamed = (then: () => void) => { onName = then; };

let forms = 0;
/** Adds the form to `host`. `join` is called once the nickname and the flag are saved; an empty nickname is fine, as the board then makes one up. */
export function joinForm(host: HTMLElement, join: () => Promise<void>) {
  const form = ($('joining') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLFormElement;
  const name = form.querySelector('input')!, country = form.querySelector('select')!, told = form.querySelector<HTMLElement>('[role=status]')!, about = form.querySelector('small')!;
  const showFlag = flagPicker(form.querySelector('.country')!), n = ++forms;
  told.id = `joining-told-${n}`;
  about.id = `joining-about-${n}`;
  name.setAttribute('aria-describedby', `${told.id} ${about.id}`);
  name.maxLength = NAME_LENGTH;
  host.append(form);
  const judge = (problem: string) => {
    told.textContent = problem;
    name.setAttribute('aria-invalid', String(!!problem));
  };
  country.addEventListener('change', () => showFlag(country.value));
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const typed = tidyName(name.value), problem = nameProblem(typed), code = acceptCountry(country.value);
    judge(problem);
    if (problem) return name.focus();
    name.value = typed;
    if (typed !== settings.name) change('name', typed);
    if (code !== settings.country) change('country', code);
    onName();
    busy = true;
    form.setAttribute('aria-busy', 'true');
    await join();
    form.removeAttribute('aria-busy');
    busy = false;
  });
  return {
    form,
    /** Starts with what is in the options. */
    fill() {
      name.value = settings.name;
      showFlag(settings.country);
      judge('');
    },
    focus: () => name.focus(),
  };
}
