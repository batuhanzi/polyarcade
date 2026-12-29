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
