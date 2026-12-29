/** A game can set the --tgl- properties on its page, for example on :root. The font is the page's own. */
export const STYLE = `
:host {
  display: contents;
  --window: var(--tgl-window, #20201e);
  --text: var(--tgl-text, #f2f2f2);
  --accent: var(--tgl-accent, #f0b429);
  --button: var(--tgl-button, #f2f2f2);
  --button-text: var(--tgl-button-text, #141414);
  --button-side: var(--tgl-button-side, #0b0b0a);
}
dialog {
  box-sizing: border-box;
  width: min(100% - 40px, 400px);
  max-width: none;
  max-height: calc(100% - 40px);
  margin: auto;
  padding: 32px 28px 28px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 0;
  background: var(--window);
  color: var(--text);
  font-size: 17px;
  font-weight: 500;
  line-height: 1.45;
  text-align: center;
  letter-spacing: normal;
  text-transform: none;
  white-space: normal;
  visibility: visible;
  pointer-events: auto;
  cursor: auto;
  user-select: text;
  -webkit-user-select: text;
}
dialog:focus {
  outline: none;
}
dialog::backdrop {
  background: rgb(8 8 8 / 0.78);
}
dialog[open] {
  animation: rise 0.32s cubic-bezier(0.16, 0.8, 0.28, 1);
}
dialog[open]::backdrop {
  animation: appear 0.32s cubic-bezier(0.16, 0.8, 0.28, 1);
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
h2 {
  margin: 0 0 16px;
  font-size: 24px;
  font-weight: 800;
  line-height: 1.2;
  text-wrap: balance;
}
p {
  margin: 14px 0;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}
p:empty {
  display: none;
}
[role='alert'] {
  color: var(--accent);
}
button {
  --deep: 5px;
  position: relative;
  box-sizing: border-box;
  display: block;
  width: calc(100% - var(--deep));
  max-width: 300px;
  height: 52px;
  margin: 24px auto 0;
  padding: 0 20px;
  border: 0;
  border-radius: 0;
  background: var(--button);
  color: var(--button-text);
  font: inherit;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
button:disabled {
  cursor: default;
}
button::after {
  content: '';
  position: absolute;
  inset: 0 calc(-1 * var(--deep)) calc(-1 * var(--deep)) 0;
  background: var(--button-side);
  clip-path: polygon(
    calc(100% - var(--deep)) 0,
    100% var(--deep),
    100% 100%,
    var(--deep) 100%,
    0 calc(100% - var(--deep)),
    calc(100% - var(--deep)) calc(100% - var(--deep))
  );
  transition: background 0.2s;
}
button:active::after {
  background: var(--accent);
}
@media (hover: hover) {
  button:enabled:hover::after {
    background: var(--accent);
  }
}
button:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 9px;
}
@media (prefers-reduced-motion: reduce) {
  dialog[open],
  dialog[open]::backdrop {
    animation: none;
  }
  button::after {
    transition: none;
  }
}
`;
