export interface Profile { id: string; name: string; command: string; args: string[]; color: string; kind: 'pwsh' | 'cmd' | 'wsl' | 'ssh' | 'posix' | 'custom'; cwd?: string }
export interface Config {
  font_family: string; font_size: number; scrollback: number;
  opacity: number; blur: 'acrylic' | 'mica' | 'none';
  default_profile: string; quick_hotkey: string;
  cursor_style: 'bar' | 'block' | 'underline'; cursor_blink: boolean; initial_cols: number; initial_rows: number; line_height: number; theme_name: string; copy_on_select: boolean; paste_warning: boolean; confirm_close: boolean; shell_integration: boolean;
  ssh_hosts: boolean;
  theme: Record<string, string>;
  keys: Record<string, string>;
  profiles: Partial<Profile>[];
}
export interface Init { appName: string; home: string; platform: string; config: Config; profiles: Profile[]; quick: boolean; elevated: boolean; configError?: string }
