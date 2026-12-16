// 브라우저 confirm/alert 대신 쓰는 페이지 안의 확인 창.
// (게임이 다른 페이지 안에 들어가 있으면 confirm/alert 가 막히는 경우가 있다)

import { h } from './dom';

function open(message: string, buttons: Array<{ label: string; cls: string; value: boolean }>): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      back.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.stopPropagation();
        close(false);
      }
    };
    const btns = buttons.map((b) => h('button', { class: `btn ${b.cls}`, onClick: () => close(b.value) }, b.label));
    const back = h('div', { class: 'dialog-back', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'dialog' }, h('p', {}, message), h('div', { class: 'row' }, ...btns)));
    back.addEventListener('pointerdown', (e) => {
      if (e.target === back) close(false);
    });
    window.addEventListener('keydown', onKey, true);
    document.body.append(back);
    btns[btns.length - 1].focus();
  });
}

export function ask(message: string, okLabel: string): Promise<boolean> {
  return open(message, [
    { label: '취소', cls: '', value: false },
    { label: okLabel, cls: 'danger-fill', value: true },
  ]);
}

export function notice(message: string): Promise<boolean> {
  return open(message, [{ label: '확인', cls: 'primary', value: true }]);
}
