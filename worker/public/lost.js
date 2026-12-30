// The four and the five on the pages for errors.
import { DIGITS } from './digits.js';
import { tubes } from './tubes.js';

tubes([...document.querySelectorAll('[data-digit]')].map((el) => ({ el, strokes: DIGITS[el.dataset.digit] })), .35);
