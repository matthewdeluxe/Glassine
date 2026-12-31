const catppuccin = (base: string, text: string, rose: string, s1: string, s2: string, red: string, green: string, yellow: string, blue: string, pink: string, teal: string, sub1: string, sub0: string) => ({
  background: base, foreground: text, cursor: rose, selectionBackground: s2,
  black: s1, red, green, yellow, blue, magenta: pink, cyan: teal, white: sub1,
  brightBlack: s2, brightRed: red, brightGreen: green, brightYellow: yellow, brightBlue: blue, brightMagenta: pink, brightCyan: teal, brightWhite: sub0,
});

export const THEMES: Record<string, Record<string, string>> = {
  'Catppuccin Mocha': catppuccin('#1e1e2e', '#cdd6f4', '#f5e0dc', '#45475a', '#585b70', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de', '#a6adc8'),
  'Catppuccin Macchiato': catppuccin('#24273a', '#cad3f5', '#f4dbd6', '#494d64', '#5b6078', '#ed8796', '#a6da95', '#eed49f', '#8aadf4', '#f5bde6', '#8bd5ca', '#b8c0e0', '#a5adcb'),
  'Catppuccin Frappé': catppuccin('#303446', '#c6d0f5', '#f2d5cf', '#51576d', '#626880', '#e78284', '#a6d189', '#e5c890', '#8caaee', '#f4b8e4', '#81c8be', '#b5bfe2', '#a5adce'),
  'Catppuccin Latte': { background: '#eff1f5', foreground: '#4c4f69', cursor: '#dc8a78', selectionBackground: '#acb0be',
    black: '#5c5f77', red: '#d20f39', green: '#40a02b', yellow: '#df8e1d', blue: '#1e66f5', magenta: '#ea76cb', cyan: '#179299', white: '#acb0be',
    brightBlack: '#6c6f85', brightRed: '#d20f39', brightGreen: '#40a02b', brightYellow: '#df8e1d', brightBlue: '#1e66f5', brightMagenta: '#ea76cb', brightCyan: '#179299', brightWhite: '#bcc0cc' },
};
