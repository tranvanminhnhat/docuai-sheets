alter table public.user_settings
  add column if not exists google_refresh_token_encrypted text,
  add column if not exists google_spreadsheet_id text;

comment on column public.user_settings.google_refresh_token_encrypted is
  'AES-256-GCM encrypted Google OAuth refresh token. Encryption key is stored only in the application environment.';

comment on column public.user_settings.google_spreadsheet_id is
  'Google spreadsheet created for and owned by this DocuAI user account.';