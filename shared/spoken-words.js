/* Spoken words: keeps the page in step with a screen reader.

   A pinned section shows its words one after the other in the same place, while the page scrolls. To a screen reader
   they are all on the screen already, so it reads on without scrolling and the picture stays behind. Here each of them
   gets a copy that cannot be seen, at the place in the page where the words show. Going to a copy scrolls the page there,
   as for any text. While a section has copies, only they are read, never the words they were made from. */
(() => {
  'use strict';

  const LISTS = 'ol, ul';

  /** @param {Element} words @returns {Element} the same words without names, styles or pictures */
  const copyOf = (words) => {
    const copy = words.cloneNode(true);
    for (const unspoken of copy.querySelectorAll('[aria-hidden="true"], canvas, svg')) unspoken.remove();
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const name of ['id', 'class', 'style', 'aria-hidden']) element.removeAttribute(name);
    }
    return copy;
  };

  /**
   * Words of a pinned section, and where they show.
   * @typedef {object} Spoken
   * @property {Element} words
   * @property {number} at          pixels the page has scrolled since the section reached the top of the screen
   * @property {boolean} [isFirst]  read before the rest of the section, such as its heading
   */
  /** @param {HTMLElement} section
      @returns {{ place: (spoken: Spoken[], screenHeight: number) => void, remove: () => void }}
        `place` makes the copies or moves them; `remove` gives the section its own words back */
  const spokenWords = (section) => {
    /** @type {Map<Element, Element>} */
    const copies = new Map();
    let homes = [];

    const makeCopies = (spoken) => {
      const [before, after] = homes = [0, 1].map(() => {
        const home = document.createElement('div');
        home.className = 'spoken-words';
        return home;
      });
      for (const { words, isFirst } of spoken) {
        const home = isFirst ? before : after;
        const copy = copyOf(words);
        const list = words.parentElement.matches(LISTS) ? words.parentElement.localName : null;
        if (list && home.lastElementChild?.localName !== list) home.append(document.createElement(list));
        (list ? home.lastElementChild : home).append(copy);
        copies.set(words, copy);
        words.setAttribute('aria-hidden', 'true');
      }
      section.prepend(before);
      section.append(after);
    };

    return {
      place: (spoken, screenHeight) => {
        if (!copies.size) makeCopies(spoken);
        // A browser brings text that is off the screen to its middle.
        for (const { words, at } of spoken) copies.get(words).style.top = `${Math.round(at + screenHeight / 2)}px`;
      },
      remove: () => {
        for (const words of copies.keys()) words.removeAttribute('aria-hidden');
        for (const home of homes) home.remove();
        copies.clear();
        homes = [];
      },
    };
  };

  Parallax.spokenWords = spokenWords;
})();
