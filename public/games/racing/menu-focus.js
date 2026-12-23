// Move the menu focus with a controller by the position of each control on the screen.
const column = { control: null, x: 0 };
const middle = ({ left, right }) => (left + right) / 2;
const sameRow = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5 * Math.min(a.height, b.height);
const gapTo = (x, { left, right }) => Math.max(left - x, x - right, 0);

// Return the control to select, or the active control if there is none in that direction.
export function neighbor(controls, active, direction) {
  const boxes = new Map(controls.map(control => [control, control.getBoundingClientRect()]));
  const from = boxes.get(active);
  if (!from) return null;
  const others = controls.filter(control => control !== active);
  if (direction === 'left' || direction === 'right') {
    const side = direction === 'left' ? -1 : 1;
    const row = others.filter(control => sameRow(from, boxes.get(control)) && (middle(boxes.get(control)) - middle(from)) * side > 0);
    return row.sort((a, b) => (middle(boxes.get(a)) - middle(boxes.get(b))) * side)[0] ?? active;
  }
  // Keep the same column through rows with fewer controls.
  const x = column.control === active ? column.x : middle(from);
  const down = direction === 'down';
  const different = others.filter(control => !sameRow(from, boxes.get(control)));
  const beyond = different.filter(control => (boxes.get(control).top > from.top) === down);
  // From the last row, continue at the other end of the menu.
  const rows = beyond.length ? beyond : different;
  if (!rows.length) return active;
  const edge = control => down ? boxes.get(control).top : -boxes.get(control).bottom;
  const nearest = boxes.get(rows.reduce((best, control) => edge(control) < edge(best) ? control : best));
  const next = rows.filter(control => sameRow(nearest, boxes.get(control)))
    .sort((a, b) => gapTo(x, boxes.get(a)) - gapTo(x, boxes.get(b)) || Math.abs(middle(boxes.get(a)) - x) - Math.abs(middle(boxes.get(b)) - x))[0];
  Object.assign(column, { control: next, x });
  return next;
}

export function moveFocus(panel, direction, selector = '.btn:enabled') {
  const controls = [...panel.querySelectorAll(selector)].filter(control => control.offsetParent);
  if (!controls.length) return;
  // The first press shows the current choice, or the main button.
  const next = neighbor(controls, document.activeElement, direction)
    ?? controls.find(control => control.matches('[aria-checked="true"], [aria-pressed="true"]'))
    ?? controls.find(control => control.matches('.go')) ?? controls[0];
  next.classList.add('pf');
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
}
