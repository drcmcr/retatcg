// Opciones de Sentry compartidas por el navegador y el servidor.
// Solo el error y su pila: sin usuario, IP, cookies, encabezados, cuerpos, parámetros ni variables locales
// (las mesas manejan contraseñas e IDs de amigo; nada de eso debe salir de Reta).
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

export const sentryOptions = {
  dsn: SENTRY_DSN,
  tracesSampleRate: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    stackFrameVariables: false,
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
  },
} as const;
