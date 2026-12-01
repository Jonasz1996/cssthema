// Monaco levert geen types voor zijn interne foutafhandeling; setup.ts gebruikt alleen dit stuk.
declare module "monaco-editor/base/common/errors" {
  export const errorHandler: {
    unexpectedErrorHandler: (error: unknown) => void;
  };
}
