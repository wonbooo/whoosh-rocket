/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KD_TIME_ZONE?: string;
  readonly VITE_KD_SERVER_URL: string;
  readonly VITE_KD_LCID: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
