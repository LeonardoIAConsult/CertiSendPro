// Textos del panel en los dos idiomas. Los mensajes que quedan en pantalla (monitor, avisos,
// errores) se guardan como par para que cambien al pulsar ES/EN aunque ya se hayan escrito.
export type Texto = string | { es: string; en: string };

export const dos = (es: string, en: string) => ({ es, en });

export const verTexto = (texto: Texto, idioma: "es" | "en"): string =>
  typeof texto === "string" ? texto : texto[idioma];

// Los marcadores {Nombre} y {Correo} NO se traducen: `ejecutarEnvioMasivoConfirmado` los busca asi.
export const CORREO_INICIAL = {
  es: {
    asunto: "Tu Certificado de Participación",
    cuerpo:
      "Hola {Nombre},\n\n¡Felicitaciones! Adjuntamos en este correo tu certificado oficial de participación.\n\nSaludos cordiales,\nEl equipo organizador.",
  },
  en: {
    asunto: "Your Certificate of Participation",
    cuerpo:
      "Hi {Nombre},\n\nCongratulations! Your official certificate of participation is attached to this email.\n\nBest regards,\nThe organizing team.",
  },
};
