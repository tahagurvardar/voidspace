import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/components/ui/Dialog';

function setup() {
  render(
    <>
      <button type="button">Before</button>
      <Dialog open onClose={() => {}} title="Example">
        <input type="checkbox" aria-label="First option" />
        <label><input type="radio" name="size" defaultChecked /> Small</label>
        <label><input type="radio" name="size" /> Large</label>
        <button type="button" disabled>Unavailable</button>
      </Dialog>
      <button type="button">After</button>
    </>,
  );
  return {
    user: userEvent.setup(),
    dialog: screen.getByRole('dialog', { name: 'Example' }),
    close: screen.getByRole('button', { name: 'Close' }),
    // The last Tab stop: the checked radio stands for its group, and the button after it is disabled.
    last: screen.getByRole('radio', { name: 'Small' }),
  };
}

describe('Dialog keyboard focus', () => {
  it('wraps forward from the last control to the first', async () => {
    const { user, close, last } = setup();
    act(() => last.focus());
    await user.tab();
    expect(close).toHaveFocus();
  });

  it('wraps backward from the first control to the last', async () => {
    const { user, close, last } = setup();
    act(() => close.focus());
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('moves backward to the last control when the dialog box itself has focus', async () => {
    const { user, dialog, last } = setup();
    dialog.tabIndex = -1; // Firefox and WebKit focus the <dialog> element natively; jsdom needs the attribute.
    act(() => dialog.focus());
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('leaves Tab between controls to the browser', async () => {
    const { user, close } = setup();
    act(() => close.focus());
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'First option' })).toHaveFocus();
  });
});
