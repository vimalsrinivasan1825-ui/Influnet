/** Alert.alert in a browser: the phone's own small question box. */
import { useEffect, useRef, type CSSProperties } from 'react';
import type { AlertButton } from 'react-native';
import { palette } from '@influnet/tokens';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export function AlertCard({ title, message, buttons, onPick, onDismiss }: {
  title: string;
  message?: string;
  buttons: AlertButton[];
  onPick: (b?: AlertButton) => void;
  onDismiss: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const cancel = buttons.find((b) => b.style === 'cancel');
  const dismiss = () => (cancel ? onPick(cancel) : buttons.length === 1 ? onPick(buttons[0]) : onDismiss());
  useEffect(() => card.current?.focus(), []);

  const row = buttons.length === 2;
  const line = `1px solid ${palette.hairline}`;
  const button = (b: AlertButton, i: number): CSSProperties => ({
    flex: 1,
    minHeight: 48,
    padding: '0 12px',
    border: 0,
    borderTop: line,
    borderLeft: row && i ? line : 0,
    background: 'none',
    font: `${b.style === 'cancel' ? 500 : 600} 16px ${FONT}`,
    color: b.style === 'destructive' ? palette.danger : palette.content,
  });

  return (
    <div
      data-app-alert
      onClick={(e) => e.target === e.currentTarget && dismiss()}
      onKeyDown={(e) => e.key === 'Escape' && dismiss()}
      style={{ position: 'fixed', inset: 0, zIndex: 100000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32, background: 'rgba(0,0,0,.42)', animation: 'app-fade-in .16s ease' }}
    >
      <div
        ref={card}
        role="alertdialog"
        aria-modal
        aria-label={title}
        tabIndex={-1}
        style={{ width: '100%', maxWidth: 310, borderRadius: 22, overflow: 'hidden', outline: 'none', background: palette.surfaceCard, fontFamily: FONT, animation: 'app-alert-in .2s cubic-bezier(.22,1,.36,1)' }}
      >
        <div style={{ padding: '22px 20px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 17, lineHeight: '23px', fontWeight: 600, color: palette.content }}>{title}</div>
          {message ? <div style={{ marginTop: 6, fontSize: 14, lineHeight: '20px', color: palette.contentSoft, whiteSpace: 'pre-line' }}>{message}</div> : null}
        </div>
        <div style={{ display: 'flex', flexDirection: row ? 'row' : 'column' }}>
          {buttons.map((b, i) => (
            <button key={b.text ?? i} type="button" style={button(b, i)} onClick={() => onPick(b)}>{b.text ?? 'OK'}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
