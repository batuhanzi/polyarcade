import { t } from './texts';

export interface ConfirmOptions {
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** Extra class for the overlay */
  className?: string;
}

/** Shows a two-button prompt over a game and returns a function that closes it. */
export function openConfirm(container: HTMLElement, opts: ConfirmOptions): () => void {
  const overlay = document.createElement('div');
  overlay.className = `arcade-overlay ${opts.className ?? ''}`.trim();
  overlay.addEventListener('pointerdown', (e) => e.stopPropagation());

  const heading = document.createElement('h2');
  heading.textContent = opts.title;
  const text = document.createElement('p');
  text.textContent = opts.message;

  const close = (): void => overlay.remove();
  const makeButton = (label: string, variant: string, action: () => void): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `arcade-btn ${variant}`;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      btn.blur();
      close();
      action();
    });
    return btn;
  };

  const actions = document.createElement('div');
  actions.className = 'arcade-modal-actions';
  actions.append(
    makeButton(opts.cancelLabel, 'arcade-btn-primary', opts.onCancel),
    makeButton(opts.confirmLabel, 'arcade-btn-danger', opts.onConfirm)
  );

  const modal = document.createElement('div');
  modal.className = 'arcade-modal';
  modal.append(heading, text, actions);
  overlay.appendChild(modal);
  container.appendChild(overlay);
  return close;
}

/** Shows a game's rules with a single button to start playing. Returns a function that closes it. */
export function openRules(
  container: HTMLElement,
  title: string,
  rules: readonly string[],
  className: string,
  onStart: () => void
): () => void {
  const overlay = document.createElement('div');
  overlay.className = `arcade-overlay ${className}`;
  overlay.addEventListener('pointerdown', (e) => e.stopPropagation());

  const heading = document.createElement('h2');
  heading.textContent = t('How to play {game}', { game: title });
  const list = document.createElement('ul');
  list.className = 'arcade-rules';
  for (const rule of rules) {
    const item = document.createElement('li');
    item.textContent = rule;
    list.append(item);
  }

  const start = document.createElement('button');
  start.type = 'button';
  start.className = 'arcade-btn arcade-btn-primary';
  start.textContent = t('Got It');
  start.addEventListener('click', () => {
    start.blur();
    onStart();
  });
  const actions = document.createElement('div');
  actions.className = 'arcade-modal-actions';
  actions.append(start);

  const modal = document.createElement('div');
  modal.className = 'arcade-modal';
  modal.append(heading, list, actions);
  overlay.append(modal);
  container.append(overlay);
  return () => overlay.remove();
}
