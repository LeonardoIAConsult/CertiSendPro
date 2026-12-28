import { LogoMark } from "./components/BrandLogo";
import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  FileText,
  Mail,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Sparkles,
  Download,
  Send,
  RefreshCw,
  LogOut,
  HelpCircle,
  Check,
  FileDown,
  User,
  LayoutGrid,
  Settings,
  ChevronRight,
  Shield,
  KeyRound,
  Info,
  Calendar,
  Layers,
  Database,
  Terminal,
  TableProperties,
  Globe,
  Sun,
  Moon,
  Coins
} from "lucide-react";
import { initAuth, googleSignIn, logout, getAccessToken, getIdToken } from "./firebaseAuth";
import { Recipient, CertificatePage } from "./types";
import {
  extractSpreadsheetId,
  fetchSpreadsheetTabs,
  fetchSpreadsheetRecipients
} from "./utils/googleSheets";
import {
  findBestRecipient,
  sincronizarEmparejamiento as sincronizarEmparejamientoPuro,
  paginaConFilaAsignada,
} from "./utils/matching";
import {
  textoAutorizacionDatos as textoAutorizacionDatosCompartido,
  textoAceptacionTerminosUso as textoAceptacionTerminosUsoCompartido,
} from "../shared/textosCasillas";
import { sanitizarCorreo } from "../shared/correo";
import { decidirNecesitaAutorizar, type LecturaAutorizacion } from "./utils/autorizacionDatos";
import { pausaAntesDelEnvioMs } from "./utils/envioLote";
import JSZip from "jszip";
import LandingPage from "./legacy/LandingPage";
// Si el chunk de la V2 no carga (deploy nuevo, red caida), cae a la landing original en vez de pantalla en blanco.
import LandingBoundary from "./components/LandingBoundary";
const LandingPageV2 = React.lazy(() => import("./components/LandingPageV2").catch(() => import("./legacy/LandingPage")));
import LegalPage from "./components/LegalPage";
import terminosMd from "./legal/terminos.md?raw";
import privacidadMd from "./legal/privacidad.md?raw";
import { translations } from "./utils/translations";
import { CORREO_INICIAL, dos, verTexto, type Texto } from "./utils/textosPanel";
import {
  type CuentaInfo,
  type EstadoSondeoPago,
  type PagoParam,
  type ResultadoFetchCuenta,
  debeDetenerSondeo,
  ejecutarRevisionSondeo,
  formatearEstadoPlan,
  formatearMotivoRechazoLote,
  leerPagoParam,
  leerPaymentId,
  leerStatusMp,
  INTERVALO_SONDEO_MS,
} from "./utils/plan";

// Helper to extract clean Canva Design ID from link
function extractCanvaDesignId(url: string): string | null {
  if (!url) return null;
  const match = url.match(/design\/([a-zA-Z0-9_-]{11,25})/);
  if (match && match[1]) {
    return match[1];
  }
  // Try clean ID match
  if (/^[a-zA-Z0-9_-]{11,25}$/.test(url.trim())) {
    return url.trim();
  }
  return null;
}

// Encabezado de autenticacion para las llamadas a /api (Tarea 1, 2026-10-05): el ID token de
// Firebase identifica al usuario ante el servidor. Si no hay sesion real de Firebase (p. ej.
// el Modo Invitado), se omite; cada ruta decide si lo exige o no.
async function construirAuthHeader(): Promise<Record<string, string>> {
  const idToken = await getIdToken();
  return idToken ? { Authorization: `Bearer ${idToken}` } : {};
}

export default function App() {
  // Auth state
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Paginas legales /terminos y /privacidad (Tarea 11, cobro real con planes, 2026-10-05).
  // Reemplaza al viejo /privacy (PrivacyPolicy.tsx, version de julio de 2026 con texto falso
  // sobre almacenamiento — H11/B30). "/privacy" sigue funcionando como ALIAS (nunca se rompe un
  // enlace ya compartido): se reescribe la barra de direcciones a "/privacidad" con
  // `replaceState` (no agrega una entrada nueva al historial) y se renderiza la misma pagina.
  const rutaLegalDesdePath = (pathname: string): "terminos" | "privacidad" | null => {
    if (pathname === "/terminos") return "terminos";
    if (pathname === "/privacidad" || pathname === "/privacy") return "privacidad";
    return null;
  };
  const [legalRoute, setLegalRoute] = useState<"terminos" | "privacidad" | null>(
    rutaLegalDesdePath(window.location.pathname)
  );

  useEffect(() => {
    if (window.location.pathname === "/privacy") {
      window.history.replaceState({}, "", "/privacidad");
    }
    const handlePopState = () => {
      setLegalRoute(rutaLegalDesdePath(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleNavigateToTerminos = () => {
    window.history.pushState({}, "", "/terminos");
    setLegalRoute("terminos");
  };

  const handleNavigateToPrivacidad = () => {
    window.history.pushState({}, "", "/privacidad");
    setLegalRoute("privacidad");
  };

  const handleNavigateToHome = () => {
    window.history.pushState({}, "", "/");
    setLegalRoute(null);
  };

  // Localization & Theme states
  const [language, setLanguage] = useState<"es" | "en">("es");
  const tx = (es: string, en: string) => (language === "en" ? en : es);
  const [theme, setTheme] = useState<"light" | "dark">("dark");

  // Connection badges
  const [isSheetsLinked, setIsSheetsLinked] = useState(false);
  const [isCanvaConnected, setIsCanvaConnected] = useState(false);
  const [isGmailActive, setIsGmailActive] = useState(false);

  // Spreadsheet state
  const [spreadsheetUrl, setSpreadsheetUrl] = useState("");
  const [spreadsheetId, setSpreadsheetId] = useState("");
  const [tabs, setTabs] = useState<string[]>([]);
  const [selectedTab, setSelectedTab] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [selectedNameCol, setSelectedNameCol] = useState<number>(0);
  const [selectedEmailCol, setSelectedEmailCol] = useState<number>(1);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<Texto | null>(null);

  // PDF & Upload Choice state
  const [activeUploadTab, setActiveUploadTab] = useState<"upload" | "canva">("upload");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [pages, setPages] = useState<CertificatePage[]>([]);
  const recipientsRef = useRef<Recipient[]>([]);
  const pagesRef = useRef<CertificatePage[]>([]);

  // Sync refs to avoid stale closure references inside async handlers
  useEffect(() => {
    recipientsRef.current = recipients;
  }, [recipients]);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);
  const [isSplitting, setIsSplitting] = useState(false);
  const [pdfError, setPdfError] = useState<Texto | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  // Canva API state
  const [canvaUrlOrId, setCanvaUrlOrId] = useState("");
  const [canvaToken, setCanvaToken] = useState("");
  const [isConnectingCanva, setIsConnectingCanva] = useState(false);

  // AI & Matching processing state
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [aiStepProgress, setAiStepProgress] = useState(0);

  // Live monitor logging system
  const [logs, setLogs] = useState<{ id: string; time: string; text: Texto; type: "info" | "success" | "warning" | "error" }[]>([
    { id: "init", time: new Date().toLocaleTimeString(), text: dos("Sistema preparado. Esperando configuración de origen...", "System ready. Waiting for a data source..."), type: "info" }
  ]);

  // Recipient queue filtering
  const [queueFilter, setQueueFilter] = useState("");

  // Email template state
  const [emailSubject, setEmailSubject] = useState(CORREO_INICIAL.es.asunto);
  const [emailBody, setEmailBody] = useState(CORREO_INICIAL.es.cuerpo);
  // El correo de ejemplo sigue al idioma del panel solo mientras nadie lo haya editado.
  useEffect(() => {
    const otro = CORREO_INICIAL[language === "en" ? "es" : "en"];
    setEmailSubject((v) => (v === otro.asunto ? CORREO_INICIAL[language].asunto : v));
    setEmailBody((v) => (v === otro.cuerpo ? CORREO_INICIAL[language].cuerpo : v));
  }, [language]);

  // Delivery state
  const [isDelivering, setIsDelivering] = useState(false);
  // A.2 (Tarea 15, 2026-10-06): true mientras la pantalla de confirmacion "pagina -> nombre ->
  // correo" esta abierta, ANTES de llamar a `ejecutarEnvioMasivoConfirmado`.
  const [confirmandoEnvio, setConfirmandoEnvio] = useState(false);

  // General Notification Banner state
  const [banner, setBanner] = useState<{ type: "success" | "error" | "info"; msg: Texto } | null>(null);

  // Drag and drop state
  const [isDragging, setIsDragging] = useState(false);

  // Logging utility helper
  const addLog = (text: Texto, type: "info" | "success" | "warning" | "error" = "info") => {
    const newLog = {
      id: Math.random().toString(),
      time: new Date().toLocaleTimeString(),
      text,
      type
    };
    setLogs((prev) => [...prev.slice(-38), newLog]);
  };

  // B28 (NO-GO del REVISOR_EXTERNO_LAP sobre el commit 1cdb8e7, vuelta 25, 2026-10-05): true desde
  // que `onAuthStateChanged` (dentro de `initAuth`) dio su PRIMERA respuesta, exito o fallo. Antes
  // de eso, `auth.currentUser` puede todavia no estar poblado (tarda en aparecer al montar): el
  // sondeo del regreso de Mercado Pago no debe afirmar "sin sesion" sobre esa duda — mientras
  // `authReady` sea false, sigue mostrando "confirmando" (ver `decidirEstadoSondeo`).
  const [authReady, setAuthReady] = useState(false);

  // Initialize auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (currentUser, activeToken) => {
        setUser(currentUser);
        setToken(activeToken);
        setNeedsAuth(false);
        setIsGmailActive(true);
        setAuthReady(true);
        addLog(dos(`Usuario de Google autenticado: ${currentUser.displayName}`, `Signed in with Google: ${currentUser.displayName}`), "success");
      },
      () => {
        setNeedsAuth(true);
        setIsGmailActive(false);
        setIsSheetsLinked(false);
        setAuthReady(true);
      }
    );
    return () => unsubscribe();
  }, []);

  // ── Mi plan y regreso de Mercado Pago (Tarea 10, cobro real con planes, 2026-10-05) ────────
  // `cuenta` es lo que devuelve GET /api/cuenta (plan/saldo/vencimiento); se refresca al cargar
  // la app (con sesion real) y despues de cada lote enviado. La logica de texto/decision es pura
  // y vive en src/utils/plan.ts (probada con node:test sin React).
  const [cuenta, setCuenta] = useState<CuentaInfo | null>(null);

  // G7 (NO-GO del REVISOR_EXTERNO_LAP sobre el commit 1cdb8e7, vuelta 25, 2026-10-05): antes
  // `fetchCuenta` devolvia solo un string y el sondeo leia la cuenta de un `cuentaRef` que un
  // `useEffect` separado sincronizaba DESPUES de este `setCuenta` — en el mismo tick en que
  // `fetchCuenta` resolvia, ese ref todavia podia tener el valor VIEJO (o `null` en la primera
  // lectura), asi que la linea base del sondeo salia mal. Ahora `fetchCuenta` devuelve los datos
  // LEIDOS en la respuesta misma (`ResultadoFetchCuenta`); quien la llama para el sondeo decide
  // con ESO, nunca con un ref. `setCuenta` sigue siendo un efecto secundario (alimenta el badge
  // "Mi plan" del header), pero deja de ser la fuente de verdad del sondeo.
  const fetchCuenta = async (): Promise<ResultadoFetchCuenta> => {
    // Modo Invitado no tiene sesion real de Firebase (sin ID token, el servidor respondería 401):
    // se queda sin "Mi plan" en vez de pedir permiso de todos modos.
    if (user?.isGuest) return { tipo: "sin-sesion" };
    try {
      const authHeader = await construirAuthHeader();
      if (!authHeader.Authorization) return { tipo: "sin-sesion" };
      const res = await fetch("/api/cuenta", { headers: authHeader });
      if (!res.ok) return { tipo: "error" };
      const data = await res.json();
      const leida: CuentaInfo = {
        plan: data.plan,
        enviosRestantes: data.enviosRestantes,
        vence: data.vence,
        renueva: data.renueva,
        // Paso 16B: saldo del plan "Pago por uso" — ya expuesto por GET /api/cuenta desde la
        // Tarea 16A-2 (`?? 0`, mismo trato que el servidor, para cuentas leidas antes de este
        // campo o cualquier respuesta rara).
        saldoPorUso: data.saldoPorUso ?? 0,
        // H8: envios gratis restantes (`null` si el servidor tiene la regla apagada).
        gratisRestantes: typeof data.gratisRestantes === "number" && Number.isFinite(data.gratisRestantes) ? Math.max(0, Math.floor(data.gratisRestantes)) : null,
        ultimoPago: data.ultimoPago ?? null,
      };
      setCuenta(leida);
      return { tipo: "ok", cuenta: leida };
    } catch (err) {
      console.error("No se pudo obtener tu cuenta:", err);
      return { tipo: "error" };
    }
  };

  // Recarga al iniciar sesion (spec §5: "el plan se refresca al cargar la app").
  useEffect(() => {
    if (!needsAuth && user && !user.isGuest) {
      fetchCuenta();
    }
  }, [needsAuth, user]);

  // ── Autorizacion de tratamiento de datos, Ley 1581 (Tarea 15, requisito B.3, 2026-10-06) ─────
  // Aviso con casilla ANTES del primer uso (texto canonico T11 de docs/legal/textos-checkout.md
  // v1.3): se consulta `GET /api/autorizacion-datos` justo despues de iniciar sesion real (no
  // Invitado, que no tiene sesion de Firebase); si todavia no autorizo, se muestra el aviso
  // modal de abajo. El servidor vuelve a exigirla en `/api/lote/iniciar` (403 sin ella) por si el
  // usuario cierra este aviso sin aceptar: esta pantalla es la comodidad, el servidor es la regla.
  const [necesitaAutorizarDatos, setNecesitaAutorizarDatos] = useState(false);
  const [aceptaAutorizacionDatos, setAceptaAutorizacionDatos] = useState(false);
  const [autorizandoDatos, setAutorizandoDatos] = useState(false);
  // MENORES (correccion vuelta 33, 2026-10-06): "carrera GET/POST de autorizacion al iniciar
  // sesion" — el GET de abajo y el POST de `handleLogin` (mas abajo en este archivo) podian
  // correr casi al mismo tiempo; si el GET resolvia DESPUES de que el POST ya hubiera puesto
  // `necesitaAutorizarDatos=false`, la volvia a poner en `true` y el modal se reabria justo tras
  // aceptar. Mientras cualquiera de los dos POST (este modal o el de `handleLogin`) esta en
  // vuelo, el GET descarta su propio resultado (`decidirNecesitaAutorizar`, src/utils/autorizacionDatos.ts).
  const autorizacionEnVueloRef = useRef(false);

  useEffect(() => {
    if (needsAuth || !user || user.isGuest) return;
    (async () => {
      let lectura: LecturaAutorizacion;
      try {
        const authHeader = await construirAuthHeader();
        if (!authHeader.Authorization) return;
        const res = await fetch("/api/autorizacion-datos", { headers: authHeader });
        if (!res.ok) {
          // MENORES (correccion vuelta 31, 2026-10-06): si el GET falla (red, servidor caido),
          // nunca se asume "ya autorizo" — se trata como NO autorizado y se muestra el modal.
          lectura = { tipo: "error" };
        } else {
          const data = await res.json();
          lectura = { tipo: "ok", autorizado: data.autorizado === true };
        }
      } catch (err) {
        console.error("No se pudo consultar la autorización de datos:", err);
        lectura = { tipo: "error" }; // MENORES: fallo de red -> tratado como NO autorizado.
      }
      const decision = decidirNecesitaAutorizar(lectura, autorizacionEnVueloRef.current);
      if (decision !== null) setNecesitaAutorizarDatos(decision);
    })();
  }, [needsAuth, user]);

  const handleAutorizarDatos = async () => {
    if (!aceptaAutorizacionDatos) return;
    setAutorizandoDatos(true);
    autorizacionEnVueloRef.current = true;
    try {
      const res = await fetch("/api/autorizacion-datos", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await construirAuthHeader()) },
        // Medio 2 (correccion vuelta 33): el servidor rechaza con 409 si este nombre no coincide
        // EXACTO con su propio PROVEEDOR_NOMBRE — es el mismo valor que ya se interpolo en el
        // texto T11 que el usuario vio y acepto (ver textoAutorizacionDatos mas abajo).
        body: JSON.stringify({ idioma: language, nombreProveedorMostrado: import.meta.env.VITE_PROVEEDOR_NOMBRE }),
      });
      if (!res.ok) {
        triggerBanner("error", dos("No se pudo guardar tu autorización. Intenta de nuevo.", "We couldn't save your authorization. Try again."));
        return;
      }
      setNecesitaAutorizarDatos(false);
      addLog(dos("Autorización de tratamiento de datos registrada.", "Data processing authorization recorded."), "success");
    } catch (err: any) {
      triggerBanner("error", dos("No se pudo guardar tu autorización. Intenta de nuevo.", "We couldn't save your authorization. Try again."));
    } finally {
      setAutorizandoDatos(false);
      autorizacionEnVueloRef.current = false;
    }
  };

  // ── Aceptacion de Terminos y Condiciones, ANTES del primer uso (O2, Dictamen Abogado_LAP ronda
  // 5, 2026-10-06, Alto) ─────────────────────────────────────────────────────────────────────────
  // Mismo patron EXACTO que la autorizacion de datos de arriba, en su PROPIA casilla/coleccion
  // (`aceptacionesUso/{uid}`, GET/POST /api/aceptacion-uso): un usuario del plan Gratis nunca
  // pasaba por el checkout del Paquete (unico lugar donde se aceptaban los Terminos), asi que
  // nunca aceptaba la secc. 12 (responsable de los datos de sus destinatarios) ni la secc. 13.3
  // (revision obligatoria antes de enviar). El servidor vuelve a exigirla en /api/lote/iniciar Y
  // en /api/mercadopago/create-preference (403 motivo "terminos") por si este aviso se cierra sin
  // aceptar.
  const [necesitaAceptarTerminosUso, setNecesitaAceptarTerminosUso] = useState(false);
  const [aceptaTerminosUso, setAceptaTerminosUso] = useState(false);
  const [aceptandoTerminosUso, setAceptandoTerminosUso] = useState(false);
  const terminosUsoEnVueloRef = useRef(false);

  useEffect(() => {
    if (needsAuth || !user || user.isGuest) return;
    (async () => {
      let lectura: LecturaAutorizacion;
      try {
        const authHeader = await construirAuthHeader();
        if (!authHeader.Authorization) return;
        const res = await fetch("/api/aceptacion-uso", { headers: authHeader });
        if (!res.ok) {
          lectura = { tipo: "error" };
        } else {
          const data = await res.json();
          lectura = { tipo: "ok", autorizado: data.aceptado === true };
        }
      } catch (err) {
        console.error("No se pudo consultar la aceptación de los Términos:", err);
        lectura = { tipo: "error" };
      }
      const decision = decidirNecesitaAutorizar(lectura, terminosUsoEnVueloRef.current);
      if (decision !== null) setNecesitaAceptarTerminosUso(decision);
    })();
  }, [needsAuth, user]);

  const handleAceptarTerminosUso = async () => {
    if (!aceptaTerminosUso) return;
    setAceptandoTerminosUso(true);
    terminosUsoEnVueloRef.current = true;
    try {
      const res = await fetch("/api/aceptacion-uso", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await construirAuthHeader()) },
        body: JSON.stringify({ idioma: language }),
      });
      if (!res.ok) {
        triggerBanner("error", dos("No se pudo guardar tu aceptación de los Términos. Intenta de nuevo.", "We couldn't save your acceptance of the Terms. Try again."));
        return;
      }
      setNecesitaAceptarTerminosUso(false);
      addLog(dos("Aceptación de los Términos y Condiciones registrada.", "Acceptance of the Terms and Conditions recorded."), "success");
    } catch (err: any) {
      triggerBanner("error", dos("No se pudo guardar tu aceptación de los Términos. Intenta de nuevo.", "We couldn't save your acceptance of the Terms. Try again."));
    } finally {
      setAceptandoTerminosUso(false);
      terminosUsoEnVueloRef.current = false;
    }
  };

  // `?pago=...`/`payment_id`/`status` al volver de Mercado Pago: se leen UNA sola vez al montar
  // (vienen de la URL con la que cargo la pagina, nunca cambian dentro de la misma sesion de la
  // app). G8: `paymentId` es el dato FIJO contra el que `decidirEstadoSondeo` compara
  // `cuenta.ultimoPago.id` — nunca una linea base capturada en tiempo de ejecucion.
  const [pagoInfo] = useState(() => ({
    pago: leerPagoParam(window.location.search) as PagoParam,
    paymentId: leerPaymentId(window.location.search),
    statusMp: leerStatusMp(window.location.search),
  }));
  const [pagoEstado, setPagoEstado] = useState<EstadoSondeoPago | null>(null);

  // Depende de `authReady` ademas de `pagoInfo` (B28): `authReady` pasa de false a true UNA sola
  // vez, cerca del montaje — si eso ocurre mientras este efecto ya esta sondeando, se reinicia con
  // el valor de `authReady` ya resuelto (perder unos segundos del contador de 2 minutos en ese
  // reinicio, que pasa como mucho una vez y muy cerca del arranque, es preferible a decidir con un
  // `authReady` desactualizado via un ref). `pagoInfo` en si nunca cambia (viene de un `useState`
  // con inicializador perezoso), asi que el unico reinicio real posible es ese.
  useEffect(() => {
    const { pago, paymentId, statusMp } = pagoInfo;
    if (!pago) return; // no hay nada que sondear.

    if (pago === "error" || statusMp === "rejected" || statusMp === "failure") {
      // Mercado Pago ya dijo que no se cobro nada: no hace falta sondear.
      setPagoEstado("rechazado");
      return;
    }

    const inicio = Date.now();
    let detenido = false;
    setPagoEstado("confirmando");

    // El exito NUNCA lo decide la URL: cada "revisar" vuelve a pedir /api/cuenta y
    // `ejecutarRevisionSondeo`/`decidirEstadoSondeo` decide con la respuesta real del servidor Y
    // el `paymentId` fijo de la URL (G8) si ya toca "activo".
    const revisar = async () => {
      if (detenido) return;
      const { estado, detener } = await ejecutarRevisionSondeo({
        pago,
        paymentId,
        statusMp,
        leerCuenta: fetchCuenta,
        authReady,
        msTranscurridos: Date.now() - inicio,
      });
      if (detenido) return;
      if (estado) setPagoEstado(estado);
      if (detener) {
        detenido = true;
        clearInterval(timerId);
      }
    };

    const timerId = setInterval(revisar, INTERVALO_SONDEO_MS);
    revisar(); // primera consulta inmediata, sin esperar los primeros 5 s.

    return () => {
      detenido = true;
      clearInterval(timerId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagoInfo, authReady]);

  // Update sheet linkage status badge
  useEffect(() => {
    if (recipients.length > 0) {
      setIsSheetsLinked(true);
    } else {
      setIsSheetsLinked(false);
    }
  }, [recipients]);

  // Update Canva status badge
  useEffect(() => {
    if (pages.length > 0) {
      setIsCanvaConnected(true);
    } else {
      setIsCanvaConnected(false);
    }
  }, [pages]);

  // Set timeout helper for notification banner
  const triggerBanner = (type: "success" | "error" | "info", msg: Texto) => {
    setBanner({ type, msg });
    setTimeout(() => setBanner(null), 6000);
  };

  // Google Sign-in Handler
  const handleLogin = async () => {
    setIsLoggingIn(true);
    addLog(dos("Iniciando flujo seguro de autenticación OAuth en Google Workspace...", "Starting secure Google Workspace sign-in (OAuth)..."), "info");
    try {
      const result = await googleSignIn();
      if (result) {
        setToken(result.accessToken);
        setUser(result.user);
        setNeedsAuth(false);
        setIsGmailActive(true);
        addLog(dos(`Acceso permitido por descriptor: ${result.user.email}`, `Access granted: ${result.user.email}`), "success");
        triggerBanner("success", dos(`¡Sesión iniciada con éxito como ${result.user.displayName}!`, `Signed in as ${result.user.displayName}!`));

        // GRAVE 3(c) (correccion vuelta 31, 2026-10-06): la casilla de autorizacion de datos
        // (T11) vive ANTES del boton "Entrar con Google" en la landing (legacy/LandingPage.tsx y LandingPageV2.tsx) — el
        // boton queda deshabilitado hasta marcarla, asi que llegar aqui YA implica que se acepto.
        // Se registra de inmediato (sin esperar un segundo clic en el modal posterior, que sigue
        // existiendo solo para usuarios YA logueados antes de esta tarea, sin autorizacion
        // vigente — ver el `useEffect` de `necesitaAutorizarDatos` mas abajo).
        if (aceptaAutorizacionDatos) {
          // MENORES (correccion vuelta 33): marca el POST "en vuelo" ANTES del fetch — el
          // `useEffect` de `necesitaAutorizarDatos` (que este mismo `setUser`/`setNeedsAuth` de
          // arriba va a disparar) descarta su propio resultado mientras este flag este en true.
          autorizacionEnVueloRef.current = true;
          try {
            const res = await fetch("/api/autorizacion-datos", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...(await construirAuthHeader()) },
              body: JSON.stringify({ idioma: language, nombreProveedorMostrado: import.meta.env.VITE_PROVEEDOR_NOMBRE }),
            });
            if (res.ok) {
              setNecesitaAutorizarDatos(false);
              setAceptaAutorizacionDatos(false);
              addLog(dos("Autorización de tratamiento de datos registrada.", "Data processing authorization recorded."), "success");
            } else {
              console.error("No se pudo registrar la autorización de datos tras el login (status no OK).");
            }
          } catch (errAuth) {
            console.error("No se pudo registrar la autorización de datos tras el login:", errAuth);
          } finally {
            autorizacionEnVueloRef.current = false;
          }
        }

        // O2 (Dictamen Abogado_LAP ronda 5, 2026-10-06): misma logica que la autorizacion de
        // datos arriba, para la SEGUNDA casilla (aceptacion de los Terminos y Condiciones) — vive
        // junto a la de autorizacion, ANTES del boton "Entrar con Google"; los botones quedan
        // deshabilitados hasta marcar AMBAS (ver LandingPage.tsx).
        if (aceptaTerminosUso) {
          terminosUsoEnVueloRef.current = true;
          try {
            const res = await fetch("/api/aceptacion-uso", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...(await construirAuthHeader()) },
              body: JSON.stringify({ idioma: language }),
            });
            if (res.ok) {
              setNecesitaAceptarTerminosUso(false);
              setAceptaTerminosUso(false);
              addLog(dos("Aceptación de los Términos y Condiciones registrada.", "Acceptance of the Terms and Conditions recorded."), "success");
            } else {
              // Medio 1 (REVISOR_EXTERNO, 2026-10-06): un console.error no basta — si el POST
              // falla (p. ej. la version cambio entre que se pinto la casilla y el login), el
              // usuario queda SIN aceptacion vigente y sin saberlo. Reabrir el modal es lo que le
              // permite reintentar; el servidor sigue exigiendo la aceptacion en /api/lote/iniciar
              // y /api/mercadopago/create-preference si esto se cierra sin volver a intentar.
              console.error("No se pudo registrar la aceptación de los Términos tras el login (status no OK).");
              setNecesitaAceptarTerminosUso(true);
            }
          } catch (errTerminos) {
            console.error("No se pudo registrar la aceptación de los Términos tras el login:", errTerminos);
            setNecesitaAceptarTerminosUso(true);
          } finally {
            terminosUsoEnVueloRef.current = false;
          }
        }
      }
    } catch (err: any) {
      const isPopupClosed = 
        err.code === "auth/popup-closed-by-user" || 
        (err.message && err.message.includes("popup-closed-by-user"));

      if (!isPopupClosed) {
        console.error(err);
      }

      if (isPopupClosed) {
        addLog(dos("Inicio de sesión cancelado: Se cerró la ventana emergente de Google. Si deseas iniciar sesión, recuerda no cerrar la ventana emergente y permitir popups en tu navegador.", "Sign-in canceled: the Google window was closed. To sign in, keep that window open and allow pop-ups in your browser."), "warning");
        triggerBanner("info", dos("Has cerrado la ventana de inicio de sesión de Google.", "You closed the Google sign-in window."));
      } else if (err.code === "auth/unauthorized-domain") {
        addLog(dos("Dominio no autorizado: agrega certisendpro.online en Firebase Console -> Authentication -> Settings -> Authorized domains.", "Unauthorized domain: add certisendpro.online in Firebase Console -> Authentication -> Settings -> Authorized domains."), "error");
        triggerBanner("error", dos("Dominio no autorizado en Firebase (auth/unauthorized-domain).", "Domain not authorized in Firebase (auth/unauthorized-domain)."));
      } else if (err.code === "auth/popup-blocked") {
        addLog(dos("El navegador bloqueó la ventana emergente. Permite popups para certisendpro.online e inténtalo de nuevo.", "Your browser blocked the pop-up. Allow pop-ups for certisendpro.online and try again."), "error");
        triggerBanner("error", dos("Popup bloqueado por el navegador. Permite ventanas emergentes.", "Pop-up blocked by the browser. Allow pop-ups."));
      } else {
        addLog(dos(`La autenticación de Google falló [${err.code || "sin código"}]: ${err.message || err}`, `Google sign-in failed [${err.code || "no code"}]: ${err.message || err}`), "error");
        triggerBanner("error", dos(`No se pudo completar la autenticación (${err.code || "error desconocido"}).`, `Sign-in couldn't be completed (${err.code || "unknown error"}).`));
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Logout Handler
  const handleLogout = async () => {
    try {
      await logout();
      setUser(null);
      setToken(null);
      setNeedsAuth(true);
      setIsGmailActive(false);
      setIsSheetsLinked(false);
      setIsCanvaConnected(false);
      // Clean everything
      setRecipients([]);
      setPages([]);
      setTabs([]);
      setSpreadsheetUrl("");
      setPdfFile(null);
      setSessionId(null);
      sessionIdRef.current = null;
      addLog(dos("Sesión cerrada. Datos locales restablecidos.", "Signed out. Local data cleared."), "warning");
      triggerBanner("info", dos("Has cerrado sesión correctamente.", "You have signed out."));
    } catch (err) {
      console.error(err);
    }
  };

  // Guest/Demo Mode Login Handler
  const handleGuestLogin = () => {
    setIsLoggingIn(true);
    addLog("Iniciando sesión en Modo Invitado de CertiSend Pro...", "info");
    setTimeout(() => {
      const guestUser = {
        displayName: "Invitado de Honor",
        email: "demo@certisend.pro",
        photoURL: "https://api.dicebear.com/7.x/bottts/svg?seed=CertiSendGuest",
        isGuest: true
      };
      setUser(guestUser);
      setToken("dummy-guest-demo-token");
      setNeedsAuth(false);
      setIsGmailActive(true);
      
      // Seed high fidelity mock spreadsheet
      setSpreadsheetUrl("https://docs.google.com/spreadsheets/d/1_demo_spreadsheet_id/edit");
      setSpreadsheetId("1_demo_spreadsheet_id");
      setTabs(["Lista de Participantes (Demo)", "Oradores Especiales"]);
      setSelectedTab("Lista de Participantes (Demo)");
      setHeaders(["Nombre Completo", "Correo Electrónico", "Código de Registro", "Rol"]);
      setSelectedNameCol(0);
      setSelectedEmailCol(1);
      
      const demoRecipients: Recipient[] = [
        { name: "Juan Pérez", email: "juan.perez@example.com", originalRowIndex: 2 },
        { name: "María Camila Restrepo", email: "camila.restrepo@example.com", originalRowIndex: 3 },
        { name: "Carlos Eduardo Gómez", email: "carlos.gomez@example.com", originalRowIndex: 4 },
        { name: "Sofia Valentina Rojas", email: "sofia.rojas@example.com", originalRowIndex: 5 },
        { name: "Alejandro Londoño", email: "alejandro.l@example.com", originalRowIndex: 6 }
      ];
      setRecipients(demoRecipients);
      setIsSheetsLinked(true);

      // Seed high-fidelity mock certificate segmentation pages
      const demoPages: CertificatePage[] = [
        {
          pageIndex: 1,
          base64: "JVBERi0xLjQKJeejx9I...", // mock representation
          extractedName: "Juan Pérez",
          matchedRecipient: demoRecipients[0],
          status: "success",
          errorMessage: null
        },
        {
          pageIndex: 2,
          base64: "JVBERi0xLjQKJeejx9I...",
          extractedName: "María Camila Restrepo",
          matchedRecipient: demoRecipients[1],
          status: "success",
          errorMessage: null
        },
        {
          pageIndex: 3,
          base64: "JVBERi0xLjQKJeejx9I...",
          extractedName: "Carlos E. Gómez",
          matchedRecipient: demoRecipients[2],
          status: "success",
          errorMessage: null
        },
        {
          pageIndex: 4,
          base64: "JVBERi0xLjQKJeejx9I...",
          extractedName: "UNKNOWN",
          matchedRecipient: null,
          status: "error",
          errorMessage: "No se pudo identificar un nombre claro con Inteligencia Artificial."
        }
      ];
      setPages(demoPages);
      setIsCanvaConnected(true);

      addLog("¡Sesión iniciada con éxito en Modo Invitado! Datos de demostración listos para explorar.", "success");
      addLog("Prueba a ajustar las columnas, descargar el ZIP, re-escanear con IA o enviar correos de simulación.", "info");
      triggerBanner("success", "¡Bienvenido al panel demo de CertiSend Pro!");
      setIsLoggingIn(false);
    }, 1200);
  };

  // Load Spreadsheet Details (Metadata and Tab Names)
  const handleLoadSpreadsheet = async () => {
    if (!spreadsheetUrl) {
      setSheetError(dos("Por favor ingresa un enlace de Google Sheets válido.", "Enter a valid Google Sheets link."));
      return;
    }

    const sId = extractSpreadsheetId(spreadsheetUrl);
    if (!sId) {
      setSheetError(dos("Enlace inválido. Asegúrate de copiar la URL completa del navegador.", "Invalid link. Copy the full URL from your browser."));
      return;
    }

    setIsLoadingSheet(true);
    setSheetError(null);
    setSpreadsheetId(sId);
    setRecipients([]);
    setTabs([]);
    addLog(dos(`Cargando información del documento de Sheets ID [${sId.substring(0, 10)}...]`, `Loading Sheets document ID [${sId.substring(0, 10)}...]`), "info");

    if (user?.isGuest) {
      setTimeout(() => {
        setTabs(["Lista de Participantes (Demo)", "Oradores Especiales"]);
        setSelectedTab("Lista de Participantes (Demo)");
        addLog("[Modo Invitado] Se cargaron las pestañas simuladas con éxito.", "success");
        setIsLoadingSheet(false);
      }, 700);
      return;
    }

    try {
      if (!token) throw new Error(tx("Acceso no autorizado. Inicia sesión de nuevo.", "Not authorized. Sign in again."));
      const loadedTabs = await fetchSpreadsheetTabs(sId, token);
      setTabs(loadedTabs);
      if (loadedTabs.length > 0) {
        setSelectedTab(loadedTabs[0]);
      }
      addLog(dos(`Pestañas detectadas: ${loadedTabs.length}`, `Tabs found: ${loadedTabs.length}`), "success");
    } catch (err: any) {
      console.error(err);
      addLog(dos(`Error al conectar con la hoja: ${err.message}`, `Couldn't connect to the sheet: ${err.message}`), "error");
      setSheetError(err.message || dos("Error al conectar con la hoja de cálculo. Verifica permisos de acceso.", "Couldn't connect to the spreadsheet. Check its sharing permissions."));
    } finally {
      setIsLoadingSheet(false);
    }
  };

  // Pull recipients and rows once a specific tab or columns are selected
  const handleFetchRows = async (tabName = selectedTab) => {
    if (!spreadsheetId || !tabName) return;

    setIsLoadingSheet(true);
    setSheetError(null);
    addLog(dos(`Recuperando filas de la pestaña: "${tabName}"...`, `Reading rows from tab "${tabName}"...`), "info");

    if (user?.isGuest) {
      setTimeout(() => {
        const demoRecipients: Recipient[] = [
          { name: "Juan Pérez", email: "juan.perez@example.com", originalRowIndex: 2 },
          { name: "María Camila Restrepo", email: "camila.restrepo@example.com", originalRowIndex: 3 },
          { name: "Carlos Eduardo Gómez", email: "carlos.gomez@example.com", originalRowIndex: 4 },
          { name: "Sofia Valentina Rojas", email: "sofia.rojas@example.com", originalRowIndex: 5 },
          { name: "Alejandro Londoño", email: "alejandro.l@example.com", originalRowIndex: 6 }
        ];
        setHeaders(["Nombre Completo", "Correo Electrónico", "Código de Registro", "Rol"]);
        setRecipients(demoRecipients);
        addLog(`[Modo Invitado] Se cargaron correctamente ${demoRecipients.length} destinatarios de la pestaña "${tabName}"!`, "success");
        triggerBanner("success", `¡Se cargaron ${demoRecipients.length} filas simuladas!`);
        setIsLoadingSheet(false);
      }, 800);
      return;
    }

    try {
      if (!token) throw new Error(tx("Sesión OAuth expirada.", "Your Google session expired."));
      const { recipients: loadedRecipients, headers: loadedHeaders } =
        await fetchSpreadsheetRecipients(
          spreadsheetId,
          tabName,
          selectedNameCol,
          selectedEmailCol,
          token
        );

      setHeaders(loadedHeaders);
      setRecipients(loadedRecipients);

      // Automatically match with existing pages if any are loaded/analyzed (A.1: asignacion
      // uno-a-uno + deteccion de homonimos sobre TODAS las paginas a la vez, nunca pagina por
      // pagina de forma independiente).
      setPages((prevPages) => {
        if (prevPages.length === 0) return prevPages;
        return sincronizarEmparejamiento(prevPages, loadedRecipients).pages;
      });

      // Attempt smart guesses for name and email column if they are initially zero/one
      if (loadedHeaders.length > 0) {
        const nameIdx = loadedHeaders.findIndex(h =>
          /nombre|name|recipient|persona|alumno/i.test(h)
        );
        const emailIdx = loadedHeaders.findIndex(h =>
          /correo|email|mail|contacto/i.test(h)
        );

        if (nameIdx !== -1 && nameIdx !== selectedNameCol) {
          setSelectedNameCol(nameIdx);
        }
        if (emailIdx !== -1 && emailIdx !== selectedEmailCol) {
          setSelectedEmailCol(emailIdx);
        }
      }

      addLog(dos(`¡Se cargaron correctamente ${loadedRecipients.length} destinatarios del Sheet!`, `Recipients loaded from the sheet: ${loadedRecipients.length}`), "success");
      triggerBanner("success", dos(`¡Se cargaron ${loadedRecipients.length} filas desde la pestaña "${tabName}"!`, `Rows loaded from tab "${tabName}": ${loadedRecipients.length}`));
    } catch (err: any) {
      console.error(err);
      addLog(dos(`Error en el volcado de destinatarios: ${err.message}`, `Couldn't load recipients: ${err.message}`), "error");
      setSheetError(err.message || dos("No se pudieron obtener las filas de la hoja.", "Couldn't read the sheet rows."));
    } finally {
      setIsLoadingSheet(false);
    }
  };

  // Re-run fetching whenever name/email select indexes change or tab is changed
  useEffect(() => {
    if (spreadsheetId && selectedTab) {
      handleFetchRows(selectedTab);
    }
  }, [selectedTab, selectedNameCol, selectedEmailCol]);

  // Handle PDF file selection and read as Base64 helper
  const handleFileChange = (file: File) => {
    if (file.type !== "application/pdf") {
      setPdfError(dos("Solo se admiten archivos PDF estándar.", "Only standard PDF files are supported."));
      return;
    }
    setPdfError(null);
    setPdfFile(file);
    setPages([]); // Clear old segment pages to ensure fresh start
    addLog(dos(`Cargado archivo local: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`, `Local file loaded: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`), "info");

    const reader = new FileReader();
    reader.onload = async () => {
      const result = reader.result as string;
      const base64 = result.split(",")[1];
      setPdfBase64(base64);
      
      // Auto-trigger high-speed splitter on this loaded file!
      await handleSplitPDF(base64);
    };
    reader.onerror = () => {
      setPdfError(dos("Error al leer el archivo PDF.", "Couldn't read the PDF file."));
    };
    reader.readAsDataURL(file);
  };

  // Split multi-page PDF into single page files on the backend
  const handleSplitPDF = async (customBase64?: string) => {
    const activeBase64 = customBase64 || pdfBase64;
    if (!activeBase64) {
      setPdfError(dos("Por favor selecciona un archivo PDF exportado desde Canva.", "Select a PDF file exported from Canva."));
      return;
    }

    setIsSplitting(true);
    setPdfError(null);
    setPages([]);
    addLog(dos("Iniciando segmentación de alta velocidad para separar páginas individuales del PDF...", "Splitting the PDF into single pages..."), "info");

    try {
      const response = await fetch("/api/split-pdf", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await construirAuthHeader()),
        },
        body: JSON.stringify({ pdfBase64: activeBase64 }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || tx("Error al procesar el PDF.", "Couldn't process the PDF."));
      }

      const jsonRes = await response.json();
      const sId = jsonRes.sessionId || null;
      const splitPages = jsonRes.pages || [];
      setSessionId(sId);
      sessionIdRef.current = sId;

      const mappedPages: CertificatePage[] = splitPages.map((p: any) => ({
        pageIndex: p.index ?? p.pageIndex,
        base64: p.base64 || "",
        extractedName: "",
        matchedRecipient: null,
        status: "idle",
        errorMessage: null,
      }));

      setPages(mappedPages);
      addLog(dos(`¡Páginas extraídas correctamente! Total: ${mappedPages.length} certificados.`, `Pages extracted. Total certificates: ${mappedPages.length}.`), "success");
      triggerBanner("success", dos(`¡PDF dividido en ${mappedPages.length} hojas individuales!`, `PDF split. Single pages: ${mappedPages.length}`));

      // Auto-trigger Gemini AI scanning on the newly segmented pages!
      setTimeout(() => {
        handleRunAIScan(mappedPages);
      }, 500);
    } catch (err: any) {
      console.error(err);
      addLog(dos(`Fallo al dividir el PDF: ${err.message}`, `Couldn't split the PDF: ${err.message}`), "error");
      setPdfError(err.message || dos("Error al dividir el documento PDF en páginas individuales.", "Couldn't split the PDF into single pages."));
    } finally {
      setIsSplitting(false);
    }
  };

  // Connect Canva URL / ID directly via the exports polling API
  const handleCanvaDirectConnect = async () => {
    const designId = extractCanvaDesignId(canvaUrlOrId);
    if (!designId) {
      triggerBanner("error", dos("URL o ID de diseño Canva no reconocido.", "Canva design URL or ID not recognized."));
      addLog(dos("Error: El formato de URL o ID ingresado para Canva no es correcto.", "Error: the Canva URL or ID format is not valid."), "error");
      return;
    }

    if (!canvaToken.trim()) {
      triggerBanner("error", dos("Requiere ingresar tu Canva Token.", "Enter your Canva token."));
      addLog(dos("Error: Para conectar en vivo requieres un Canva Access Token.", "Error: a Canva access token is required to connect."), "error");
      return;
    }

    setIsConnectingCanva(true);
    addLog(dos(`Conectando con Canva para exportar diseño ID [${designId}]...`, `Connecting to Canva to export design ID [${designId}]...`), "info");
    addLog(dos("Generando exportación asíncrona de PDF oficial de Canva Connect API...", "Requesting the PDF export from the Canva Connect API..."), "warning");

    try {
      const res = await fetch("/api/canva/export-design", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await construirAuthHeader()),
        },
        body: JSON.stringify({
          designId,
          canvaToken: canvaToken.trim(),
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || tx("Fallo inesperado de conexión con Canva API", "Unexpected Canva API connection error"));
      }

      const { pdfBase64: fetchedBase64 } = await res.json();
      addLog(dos("¡Canva PDF descargado correctamente a nuestro servidor!", "Canva PDF downloaded to our server."), "success");

      // Auto trigger splitter on this newly downloaded Canva PDF base64!
      await handleSplitPDF(fetchedBase64);
    } catch (err: any) {
      console.error(err);
      addLog(dos(`Error en Canva Direct: ${err.message}`, `Canva error: ${err.message}`), "error");
      triggerBanner("error", err.message || dos("Fallo al conectar o descargar de tu cuenta de Canva.", "Couldn't connect to or download from your Canva account."));
    } finally {
      setIsConnectingCanva(false);
    }
  };

  // ── Emparejamiento final pagina<->destinatario (Tarea 15, requisito A.1, 2026-10-06) ─────────
  // Punto UNICO que decide el `matchedRecipient` final de un grupo de paginas: antes, cada sitio
  // de esta app llamaba a `findBestRecipient` pagina por pagina de forma INDEPENDIENTE, asi que
  // nunca se garantizaba asignacion uno-a-uno (un destinatario podia terminar emparejado con DOS
  // paginas) y nunca se detectaban homonimos (dos filas con el mismo nombre en la hoja).
  // `findBestRecipient` sigue usandose tal cual para la vista "en vivo" de los bucles de escaneo
  // (feedback de progreso mientras la IA todavia esta corriendo); esta funcion es la que FIJA el
  // resultado final.
  //
  // Medio 2 (correccion vuelta 31, 2026-10-06): la logica PURA (sin `addLog`, sin React) se
  // extrajo a `src/utils/matching.ts` (`sincronizarEmparejamiento`), probada con node:test (rama
  // de homonimos, desempate, e invariante "dos paginas nunca quedan con la misma fila"). Este
  // envoltorio solo traduce los `eventos` que la funcion pura devuelve a `addLog`, para no
  // duplicar la logica de asignacion aqui.
  const sincronizarEmparejamiento = (
    paginas: CertificatePage[],
    destinatarios: Recipient[]
  ): { pages: CertificatePage[]; matchedCount: number; needsReviewCount: number } => {
    const resultado = sincronizarEmparejamientoPuro(paginas, destinatarios);
    for (const evento of resultado.eventos) {
      if (evento.tipo === "homonimo") {
        addLog(
          dos(`[Revisión manual] Página ${evento.pageIndex}: "${evento.extractedName}" coincide con más de un destinatario con el mismo nombre en la hoja (homónimos); asígnalo manualmente.`, `[Manual review] Page ${evento.pageIndex}: "${evento.extractedName}" matches more than one recipient with the same name in the sheet; assign it manually.`),
          "warning"
        );
      } else if (evento.tipo === "coincidencia") {
        addLog(
          dos(`[Coincidencia] Página ${evento.pageIndex}: "${evento.extractedName}" -> ${evento.recipientName} (${Math.round(evento.score * 100)}% similitud)`, `[Match] Page ${evento.pageIndex}: "${evento.extractedName}" -> ${evento.recipientName} (${Math.round(evento.score * 100)}% similarity)`),
          "success"
        );
      } else {
        addLog(dos(`[Sin coincidencia] Página ${evento.pageIndex}: "${evento.extractedName}" no tiene un destinatario compatible en la hoja.`, `[No match] Page ${evento.pageIndex}: "${evento.extractedName}" has no matching recipient in the sheet.`), "warning");
      }
    }
    return { pages: resultado.pages, matchedCount: resultado.matchedCount, needsReviewCount: resultado.needsReviewCount };
  };

  // Trigger Gemini AI scanning on each split page to extract recipient name
  const handleRunAIScan = async (pagesToUse?: any) => {
    // Ensure activePages uses pagesRef.current rather than stale pages closure,
    // and skip any React SyntheticEvent object passed if clicked directly.
    const activePages = (Array.isArray(pagesToUse) && pagesToUse.length > 0) ? pagesToUse : pagesRef.current;
    if (activePages.length === 0) return;

    // Use latest recipients to avoid empty/stale lists due to closures
    const activeRecipients = recipientsRef.current;

    // Detect pages that actually need scanning (either idle, error, or missing extracted name)
    const pagesToScan = activePages.map((page, index) => {
      const needsScan = page.status !== "success" || !page.extractedName || page.extractedName === "UNKNOWN";
      return { page, index, needsScan };
    });

    const totalToScan = pagesToScan.filter((p) => p.needsScan).length;
    if (totalToScan === 0) {
      addLog(dos("Todos los nombres han sido extraídos previamente. Iniciando cruce y emparejamiento inteligente de forma local con la lista del Google Sheet...", "All names were already extracted. Matching them with the Google Sheet list..."), "info");

      const { pages: updatedPages, matchedCount, needsReviewCount } = sincronizarEmparejamiento(activePages, activeRecipients);

      setPages(updatedPages);
      const sufijoRevision = needsReviewCount > 0 ? dos(` (${needsReviewCount} necesitan revisión manual por homónimos)`, ` (need manual review because of repeated names: ${needsReviewCount})`) : dos("", "");
      triggerBanner("success", dos(`¡Cruce de datos completado! Se emparejaron ${matchedCount} de ${activePages.length} certificados.${sufijoRevision.es}`, `Matching done. Certificates matched: ${matchedCount} of ${activePages.length}.${sufijoRevision.en}`));
      return;
    }

    setIsProcessingAI(true);
    setAiStepProgress(0);
    addLog(dos(`Iniciando escaneo con IA (Gemini 3.5 Flash) de ${totalToScan} certificados pendientes...`, `Starting AI scan (Gemini 3.5 Flash). Pending certificates: ${totalToScan}...`), "warning");

    const currentPages = [...activePages];

    if (user?.isGuest) {
      let scannedCount = 0;
      const mockNames = [
        "Juan Pérez",
        "María Camila Restrepo",
        "Carlos Eduardo Gómez",
        "Sofia Valentina Rojas",
        "Alejandro Londoño"
      ];

      // Mark pages as analyzing
      pagesToScan.forEach(({ index, needsScan }) => {
        if (needsScan) {
          currentPages[index] = {
            ...currentPages[index],
            status: "analyzing",
            extractedName: "",
            matchedRecipient: null,
            errorMessage: null,
          };
        }
      });
      setPages([...currentPages]);

      for (let i = 0; i < currentPages.length; i++) {
        const pageInfo = pagesToScan.find((p) => p.index === i);
        if (!pageInfo || !pageInfo.needsScan) {
          continue;
        }

        scannedCount++;
        setAiStepProgress(scannedCount);
        addLog(`[Modo Invitado] Analizando certificado digital página ${currentPages[i].pageIndex} con IA...`, "info");

        await new Promise((resolve) => setTimeout(resolve, 1000));

        const name = mockNames[i % mockNames.length];
        const { best, score } = findBestRecipient(name, activeRecipients);

        currentPages[i] = {
          ...currentPages[i],
          extractedName: name,
          matchedRecipient: best,
          status: "success",
          errorMessage: null,
        };

        if (best) {
          addLog(`[IA Invitado] Página ${currentPages[i].pageIndex}: Extraído: "${name}" -> Emparejado (${Math.round(score * 100)}% sim) con ${best.name}.`, "success");
        } else {
          addLog(`[IA Invitado] Página ${currentPages[i].pageIndex}: Extraído: "${name}" -> Sin coincidencia exacta en el Sheet.`, "warning");
        }

        setPages([...currentPages]);
      }

      // A.1: pase final que FIJA el emparejamiento (uno-a-uno + homonimos); el bucle de arriba
      // solo daba una vista en vivo pagina por pagina mientras "escaneaba".
      const { pages: finalGuestPages, needsReviewCount: needsReviewGuest } = sincronizarEmparejamiento(currentPages, activeRecipients);
      setPages(finalGuestPages);

      setIsProcessingAI(false);
      addLog("¡Simulación de análisis masivo con Inteligencia Artificial completado!", "success");
      triggerBanner(
        "success",
        needsReviewGuest > 0
          ? `¡Análisis simulado con IA finalizado! ${needsReviewGuest} página(s) necesitan revisión manual por homónimos.`
          : "¡Análisis simulado con IA finalizado!"
      );
      return;
    }

    // Mark active ones as analyzing, keep successful ones untouched
    pagesToScan.forEach(({ index, needsScan }) => {
      if (needsScan) {
        currentPages[index] = {
          ...currentPages[index],
          status: "analyzing",
          extractedName: "",
          matchedRecipient: null,
          errorMessage: null,
        };
      }
    });
    setPages([...currentPages]);

    let scannedCount = 0;

    // Process pages sequentially with rate limit pacing and automated client+server retries
    for (let i = 0; i < currentPages.length; i++) {
      const pageInfo = pagesToScan.find((p) => p.index === i);
      if (!pageInfo || !pageInfo.needsScan) {
        continue;
      }

      const page = currentPages[i];
      scannedCount++;
      setAiStepProgress(scannedCount);
      addLog(dos(`[HOJA ${page.pageIndex}] Analizando certificado e identificando nombre... (${scannedCount}/${totalToScan})`, `[PAGE ${page.pageIndex}] Reading the certificate name... (${scannedCount}/${totalToScan})`), "info");

      let name = "UNKNOWN";
      let success = false;
      let attempt = 0;
      let lastErrorMessage = "";

      while (!success && attempt < 3) {
        attempt++;
        try {
          // Dynamic pacing delay to protect the Gemini free-tier rate limits (15 requests per minute)
          // 15 requests per minute is exactly 4000ms. We use 4300ms for safety.
          let pacingDelay = 4300; 
          if (attempt > 1) {
            pacingDelay = 6000 * attempt; // exponentially backed off delay on retries
            addLog(dos(`[RETRY] Reintentando página ${page.pageIndex} (Intento ${attempt}/3) en ${pacingDelay / 1000}s...`, `[RETRY] Retrying page ${page.pageIndex} (attempt ${attempt}/3) in ${pacingDelay / 1000}s...`), "warning");
          } else if (scannedCount === 1) {
            pacingDelay = 0; // immediate request for the very first page
          }

          if (pacingDelay > 0) {
            await new Promise((resolve) => setTimeout(resolve, pacingDelay));
          }

          const res = await fetch("/api/analyze-page", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(await construirAuthHeader()),
            },
            body: JSON.stringify({
              sessionId: sessionIdRef.current || sessionId || undefined,
              pageIndex: page.pageIndex,
              pdfPageBase64: page.base64 || undefined,
              recipientNames: activeRecipients.map((r) => r.name)
            }),
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || tx("Error al conectar con la Inteligencia Artificial.", "Couldn't reach the AI service."));
          }

          const data = await res.json();
          name = data.name || "UNKNOWN";
          page.base64 = data.base64 || page.base64 || "";
          success = true;
        } catch (err: any) {
          lastErrorMessage = err.message || tx("Fallo inesperado al analizar la página.", "Unexpected error while analyzing the page.");
          console.warn(`Attempt ${attempt} failed for page ${page.pageIndex}:`, lastErrorMessage);
          
          if (lastErrorMessage.toLowerCase().includes("quota") || lastErrorMessage.toLowerCase().includes("429") || lastErrorMessage.toLowerCase().includes("limit") || lastErrorMessage.toLowerCase().includes("exhausted")) {
            // Wait an additional 8 seconds if we hit a rate limit
            await new Promise((resolve) => setTimeout(resolve, 8000));
          }
        }
      }

      if (success) {
        // Perform fuzzy matching with the Sheet recipients
        const { best, score } = findBestRecipient(name, activeRecipients);
        const isKnown = name !== "UNKNOWN";

        currentPages[i] = {
          ...page,
          extractedName: name,
          matchedRecipient: best,
          status: isKnown ? "success" : "error",
          errorMessage: isKnown ? null : dos("No se pudo identificar un nombre claro con Inteligencia Artificial.", "The AI couldn't find a clear name."),
        };

        if (isKnown) {
          if (best) {
            addLog(dos(`[HOJA ${page.pageIndex}] Extraído: [${name}] -> Emparejado (${Math.round(score * 100)}% sim) con ${best.name}.`, `[PAGE ${page.pageIndex}] Extracted: [${name}] -> Matched (${Math.round(score * 100)}% sim) with ${best.name}.`), "success");
          } else {
            addLog(dos(`[HOJA ${page.pageIndex}] Extraído: [${name}] -> Sin coincidencia en el Sheet.`, `[PAGE ${page.pageIndex}] Extracted: [${name}] -> No match in the sheet.`), "warning");
          }
        } else {
          addLog(dos(`[HOJA ${page.pageIndex}] No se ha podido reconocer ningún nombre legible en esta página.`, `[PAGE ${page.pageIndex}] No readable name found on this page.`), "error");
        }
      } else {
        addLog(dos(`[HOJA ${page.pageIndex}] Falló tras 3 intentos con IA: ${lastErrorMessage}`, `[PAGE ${page.pageIndex}] Failed after 3 AI attempts: ${lastErrorMessage}`), "error");
        currentPages[i] = {
          ...page,
          status: "error",
          errorMessage: lastErrorMessage || dos("La IA falló tras múltiples reintentos.", "The AI failed after several attempts."),
        };
      }

      // Live update UI state so user sees ongoing progress instantly
      setPages([...currentPages]);
    }

    // Final step (A.1): este es el pase que de verdad FIJA el emparejamiento de esta rama —
    // uno-a-uno sobre TODAS las paginas a la vez, nunca pagina por pagina de forma independiente,
    // y sin asignar a ciegas cuando el mejor candidato es un homonimo.
    addLog(dos("Sincronizando de forma masiva los resultados de la IA con la lista de Google Sheet...", "Matching the AI results with the Google Sheet list..."), "info");
    const { pages: finalPages, matchedCount, needsReviewCount } = sincronizarEmparejamiento(currentPages, activeRecipients);

    setPages(finalPages);
    setIsProcessingAI(false);
    const sufijoRevision = needsReviewCount > 0 ? dos(` ${needsReviewCount} necesitan revisión manual por homónimos.`, ` Need manual review because of repeated names: ${needsReviewCount}.`) : dos("", "");
    addLog(dos(`Análisis e inteligente emparejado de nombres finalizado. Total emparejados: ${matchedCount} de ${finalPages.length}.${sufijoRevision.es}`, `Name analysis and matching finished. Matched: ${matchedCount} of ${finalPages.length}.${sufijoRevision.en}`), "success");
    triggerBanner("success", dos(`¡Filtrado finalizado! Se emparejaron ${matchedCount} certificados.${sufijoRevision.es}`, `Done. Certificates matched: ${matchedCount}.${sufijoRevision.en}`));
  };

  // Perform a manual pairing update for a specific page
  // A.1 (Tarea 15, 2026-10-06): se busca por `originalRowIndex` (id estable de la fila), nunca
  // por nombre — con homonimos, `recipients.find(r => r.name === recipientName)` siempre
  // devolvia la PRIMERA fila con ese nombre, nunca la que el usuario elegia realmente en el
  // selector (ver las opciones del <select>, que ahora mandan el `originalRowIndex` como valor).
  // Medio 2 (correccion vuelta 31, 2026-10-06): el emparejamiento MANUAL avisa e impide asignar
  // una fila que ya esta asignada a OTRA pagina — antes podia dejar dos paginas con el mismo
  // destinatario (exactamente el bug que `assignRecipientsOneToOne`/`sincronizarEmparejamiento`
  // ya evitan en el emparejamiento automatico, ver src/utils/matching.ts). `paginaConFilaAsignada`
  // (PURA, con pruebas en tests/matching.test.ts) decide si hay conflicto.
  const handleManualPairing = (pageIndex: number, recipientRowIndex: string) => {
    if (recipientRowIndex !== "__none__") {
      const rowIndex = Number(recipientRowIndex);
      const otraPagina = paginaConFilaAsignada(pages, pageIndex, rowIndex);
      if (otraPagina) {
        const matched = recipients.find((r) => r.originalRowIndex === rowIndex) || null;
        const mensaje = dos(`No se puede asignar: "${matched?.name ?? "este destinatario"}" ya está asignado a la página ${otraPagina.pageIndex}. Desasócialo primero.`, `Can't assign: "${matched?.name ?? "this recipient"}" is already assigned to page ${otraPagina.pageIndex}. Unassign it first.`);
        addLog(dos(`[HOJA ${pageIndex}] ${mensaje.es}`, `[PAGE ${pageIndex}] ${mensaje.en}`), "error");
        triggerBanner("error", mensaje);
        return;
      }
    }

    const updated = pages.map((p) => {
      if (p.pageIndex === pageIndex) {
        if (recipientRowIndex === "__none__") {
          addLog(dos(`[HOJA ${pageIndex}] Desasociado manualmente del destinatario anterior.`, `[PAGE ${pageIndex}] Manually unassigned from the previous recipient.`), "info");
          return { ...p, matchedRecipient: null };
        }
        const rowIndex = Number(recipientRowIndex);
        const matched = recipients.find((r) => r.originalRowIndex === rowIndex) || null;
        if (matched) {
          addLog(dos(`[HOJA ${pageIndex}] Asociado manualmente con ${matched.name}.`, `[PAGE ${pageIndex}] Manually assigned to ${matched.name}.`), "success");
        }
        return { ...p, matchedRecipient: matched };
      }
      return p;
    });
    setPages(updated);
  };

  // Create ZIP of all renamed pages and trigger direct download
  const handleDownloadZIPProducts = async () => {
    if (pages.length === 0) {
      triggerBanner("error", dos("No hay páginas de certificado disponibles para descargar.", "There are no certificate pages to download."));
      return;
    }

    const pendingPagesCount = pages.filter((p) => p.status === "idle" || p.status === "analyzing").length;
    if (pendingPagesCount > 0) {
      const confirmDownload = window.confirm(
        tx(
          `Atención: Hay ${pendingPagesCount} certificados que aún no han sido analizados por la Inteligencia Artificial.\n\nSi descargas ahora, estos archivos se guardarán con nombres genéricos ("Pagina_X.pdf").\n\n¿Deseas descargar el ZIP de todas formas?`,
          `Certificates the AI has not analyzed yet: ${pendingPagesCount}.\n\nIf you download now, those files will get generic names ("Pagina_X.pdf").\n\nDownload the ZIP anyway?`
        )
      );
      if (!confirmDownload) return;
    }

    addLog(dos("Comenzando consolidación y compresión de certificados procesados...", "Packing and compressing the certificates..."), "info");

    const updatedPages = [...pages];
    const missingBase64Pages = updatedPages.filter((p) => !p.base64);

    if (missingBase64Pages.length > 0) {
      const currentSessionId = sessionIdRef.current || sessionId;
      if (!currentSessionId) {
        triggerBanner("error", dos("La sesión del PDF ha expirado o no es válida. Por favor, selecciona y carga el archivo PDF nuevamente.", "The PDF session expired or is not valid. Select and upload the PDF file again."));
        addLog(dos("Error: El identificador de la sesión PDF ha expirado.", "Error: the PDF session expired."), "error");
        return;
      }

      addLog(dos(`Descargando en paralelo datos PDF de alta resolución para ${missingBase64Pages.length} certificados faltantes desde el servidor...`, `Downloading missing certificates from the server: ${missingBase64Pages.length}...`), "warning");
      try {
        const promises = updatedPages.map(async (p, idx) => {
          if (!p.base64) {
            const res = await fetch("/api/get-page-pdf", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
                ...(await construirAuthHeader()),
              },
              body: JSON.stringify({
                sessionId: currentSessionId,
                pageIndex: p.pageIndex,
              }),
            });
            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.error || tx(`Error al recuperar la página ${p.pageIndex}`, `Couldn't get page ${p.pageIndex}`));
            }
            const data = await res.json();
            updatedPages[idx] = { ...p, base64: data.base64 };
          }
        });
        await Promise.all(promises);
        setPages(updatedPages);
        addLog(dos("¡Todos los datos estructurados consolidados con éxito!", "All certificates are ready."), "success");
      } catch (err: any) {
        console.error(err);
        addLog(dos(`Error al preparar el ZIP de descargas: ${err.message}`, `Couldn't prepare the ZIP: ${err.message}`), "error");
        triggerBanner("error", dos("Fallo al pre-cargar páginas del PDF.", "Couldn't load the PDF pages."));
        return;
      }
    }

    const zip = new JSZip();
    let count = 0;

    updatedPages.forEach((p) => {
      // Determine the filename based on matched recipient, fallback to Gemini recognized name, fallback to page no.
      let nameRepresentation = "Certificado";
      if (p.matchedRecipient) {
        nameRepresentation = p.matchedRecipient.name;
      } else if (p.extractedName && p.extractedName !== "UNKNOWN") {
        nameRepresentation = p.extractedName;
      } else {
        nameRepresentation = `Pagina_${p.pageIndex}`;
      }

      // Sanitize filename to avoid invalid zip characters
      const sanitizedFilename = nameRepresentation
        .replace(/[^a-zA-Z0-9\såéíóúÁÉÍÓÚñÑ_-]/g, "")
        .trim()
        .replace(/\s+/g, "_") + ".pdf";

      // Decode Base64 to binary Array
      const binaryString = atob(p.base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      zip.file(sanitizedFilename, bytes);
      count++;
    });

    try {
      const content = await zip.generateAsync({ type: "blob" });
      const downloadUrl = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `Certificados_Divididos_${new Date().toISOString().split("T")[0]}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      addLog(dos(`¡Descarga ZIP ejecutada! Se empaquetaron con éxito ${count} certificados ordenados.`, `ZIP downloaded. Certificates included: ${count}.`), "success");
      triggerBanner("success", dos(`¡Se ha descargado correctamente un archivo ZIP con ${count} certificados ordenados!`, `ZIP file downloaded. Certificates included: ${count}`));
    } catch (err: any) {
      console.error(err);
      addLog(dos(`Error al compilar el ZIP: ${err.message}`, `Couldn't build the ZIP: ${err.message}`), "error");
      triggerBanner("error", dos("Error al compilar el paquete ZIP.", "Couldn't build the ZIP file."));
    }
  };

  // Run bulk delivery via Gmail endpoint (Only upon manual confirmation - "User approves")
  // A.2 (Tarea 15, 2026-10-06): antes de enviar, el `window.confirm` generico no mostraba A QUIEN
  // le llegaba cada certificado — solo "¿autorizas el envio de N correos?". `handleSendEmails`
  // ahora solo ABRE la pantalla de confirmacion (lista pagina->nombre->correo, ver el modal en el
  // render); el envio real quedo en `ejecutarEnvioMasivoConfirmado`, que el boton de esa pantalla
  // dispara.
  const handleSendEmails = () => {
    const matchedCount = pages.filter((p) => p.matchedRecipient !== null).length;
    if (matchedCount === 0) {
      triggerBanner("error", dos("No hay certificados asociados a correos válidos para enviar.", "No certificates are matched to valid emails."));
      return;
    }
    setConfirmandoEnvio(true);
  };

  const ejecutarEnvioMasivoConfirmado = async () => {
    setConfirmandoEnvio(false);
    const matchedCount = pages.filter((p) => p.matchedRecipient !== null).length;
    if (matchedCount === 0) {
      triggerBanner("error", dos("No hay certificados asociados a correos válidos para enviar.", "No certificates are matched to valid emails."));
      return;
    }

    setIsDelivering(true);
    addLog(dos(`Despachando masivamente ${matchedCount} certificados mediante la API oficial de Gmail...`, `Sending certificates through the official Gmail API: ${matchedCount}...`), "warning");
    const updatedPages = [...pages];

    if (user?.isGuest) {
      for (let i = 0; i < updatedPages.length; i++) {
        const page = updatedPages[i];
        if (!page.matchedRecipient) continue;

        updatedPages[i] = { ...page, status: "sending" };
        setPages([...updatedPages]);

        await new Promise((resolve) => setTimeout(resolve, 800));

        updatedPages[i] = {
          ...page,
          status: "sent",
          errorMessage: null,
        };
        addLog(`[SIMULACIÓN ENVIADO] Correo premium enviado a: ${page.matchedRecipient.name} (${page.matchedRecipient.email})`, "success");
        setPages([...updatedPages]);
      }
      setIsDelivering(false);
      addLog("¡Listo! Envío simulado finalizado sin errores. Todos los destinatarios marcados con éxito.", "success");
      triggerBanner("success", "¡Envío simulado completado con éxito!");
      return;
    }

    // Límites de plan en el servidor (Tarea 3, cobro real con planes, 2026-10-05): antes de
    // enviar un solo correo real, se pide permiso para el tamaño exacto del lote. El servidor
    // decide y cuenta; si no alcanza, no se envía nada todavía.
    //
    // A.3 (Tarea 15, requisito §13.3(c)/§12.4 del legal, 2026-10-06): se manda ademas `pares`
    // (pagina->fila->correo de CADA pagina con destinatario) para que el servidor guarde la
    // huella HMAC de confirmacion del lote (server/huellaLote.ts), sin mandar nunca el correo en
    // claro mas alla de esta peticion — el servidor firma y nunca lo guarda sin hashear.
    // GRAVE 3 (correccion vuelta 33, 2026-10-06): se sanitiza el correo AQUI tambien (mismo
    // `sanitizarCorreo` compartido que usa el servidor en `normalizarCorreo`/`cleanTo`) — asi la
    // huella que el servidor calcula al confirmar el lote ya coincide con el valor que de verdad
    // se va a comparar en `/api/send-email`, sin depender solo de que el servidor normalice igual.
    const pares = pages
      .filter((p) => p.matchedRecipient !== null)
      .map((p) => ({ pagina: p.pageIndex, fila: p.matchedRecipient!.originalRowIndex, correo: sanitizarCorreo(p.matchedRecipient!.email) }));

    let loteId: string;
    try {
      const resLote = await fetch("/api/lote/iniciar", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await construirAuthHeader()),
        },
        body: JSON.stringify({ cantidad: matchedCount, pares }),
      });
      const dataLote = await resLote.json().catch(() => ({} as any));

      if (!resLote.ok || !dataLote.permitido) {
        // B.3 (Tarea 15): un rechazo SIN `motivo` (p. ej. 403 por falta de autorizacion de
        // datos, o cualquier otro error con `dataLote.error`) usaba antes SIEMPRE
        // `formatearMotivoRechazoLote`, que con `motivo=undefined` caia al texto de "limite
        // gratis" — incorrecto para ese caso. Si el servidor mando un `error` explicito, se
        // muestra ESE texto; solo se usa el formateador de motivos de plan cuando no hay uno.
        const mensaje = dataLote.error
          ? String(dataLote.error)
          : // Paso 16B: el mensaje de "saldo_insuficiente" menciona las DOS fuentes de saldo
            // pagado — `dataLote.enviosRestantes` (Paquete) viene de la respuesta de
            // /api/lote/iniciar; `cuenta?.saldoPorUso` viene de la cuenta YA cargada en el
            // cliente (/api/lote/iniciar no manda el saldo Por uso en su respuesta de rechazo).
            formatearMotivoRechazoLote(dataLote.motivo, dataLote.enviosRestantes, cuenta?.saldoPorUso, matchedCount, language, dataLote.gratisRestantes);
        addLog(mensaje, "error");
        triggerBanner("error", mensaje);
        // GRAVE 3(d) (correccion vuelta 31, 2026-10-06): un 403 con `motivo: "autorizacion"`
        // reabre el modal de autorizacion de datos (en vez de solo mostrar el texto de error) —
        // cubre tambien al usuario YA logueado antes de esta tarea, sin autorizacion vigente.
        if (resLote.status === 403 && dataLote.motivo === "autorizacion") {
          setNecesitaAutorizarDatos(true);
        }
        // Medio 1 (REVISOR_EXTERNO, 2026-10-06): mismo trato para `motivo: "terminos"` (O2) — un
        // usuario YA logueado antes de esa tarea, sin aceptacion vigente de los Terminos, tambien
        // debe ver el modal reabierto, no solo el texto de error.
        if (resLote.status === 403 && dataLote.motivo === "terminos") {
          setNecesitaAceptarTerminosUso(true);
        }
        setIsDelivering(false);
        return;
      }
      loteId = dataLote.loteId;
    } catch (err: any) {
      console.error("Error al iniciar el lote de envío:", err);
      addLog(dos(`Error al validar tu lote de envío: ${err.message}`, `Couldn't validate your batch: ${err.message}`), "error");
      triggerBanner("error", dos("No se pudo validar tu lote de envío. Intenta de nuevo.", "We couldn't validate your batch. Try again."));
      setIsDelivering(false);
      return;
    }

    // Medio 6 (REVISOR_EXTERNO, 2026-10-06): pausa minima entre envios REALES (nunca entre paginas
    // sin destinatario, que ni llaman a la red) para no chocar con el limitador de /api por uid —
    // ver src/utils/envioLote.ts.
    let enviosRealizados = 0;
    for (let i = 0; i < updatedPages.length; i++) {
      const page = updatedPages[i];
      if (!page.matchedRecipient) continue;

      const pausaMs = pausaAntesDelEnvioMs(enviosRealizados);
      if (pausaMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, pausaMs));
      }
      enviosRealizados++;

      updatedPages[i] = { ...page, status: "sending" };
      setPages([...updatedPages]);

      try {
        const recipient = page.matchedRecipient;
        // Build customized body content replacing variables
        const customBodyHtml = emailBody
          .replace(/{Nombre}/g, recipient.name)
          .replace(/{Correo}/g, recipient.email)
          .replace(/\n/g, "<br>");

        const filename = `${recipient.name.replace(/\s+/g, "_")}.pdf`;

        const res = await fetch("/api/send-email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(await construirAuthHeader()),
          },
          body: JSON.stringify({
            accessToken: token,
            to: recipient.email,
            subject: emailSubject.replace(/{Nombre}/g, recipient.name),
            body: customBodyHtml,
            pdfBase64: page.base64 || undefined,
            sessionId: sessionIdRef.current || sessionId || undefined,
            pageIndex: page.pageIndex,
            // Medio 3 (correccion vuelta 31, 2026-10-06): la fila del destinatario que el servidor
            // usa para recalcular la huella HMAC y comprobar que este envio es uno de los que se
            // confirmaron al iniciar el lote (ver /api/lote/iniciar, server.ts).
            fila: recipient.originalRowIndex,
            filename: filename,
            loteId,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || tx("Fallo en la llamada a la API de Gmail", "Gmail API call failed"));
        }

        updatedPages[i] = {
          ...page,
          status: "sent",
          errorMessage: null,
        };
        addLog(dos(`[CERTIFICADO ENVIADO] Despachado con éxito a ${recipient.name} (${recipient.email})`, `[CERTIFICATE SENT] Sent to ${recipient.name} (${recipient.email})`), "success");
      } catch (err: any) {
        console.error(`Error sending email for page ${page.pageIndex}:`, err);
        addLog(dos(`[ERROR ENVÍO] Falló la entrega a ${page.matchedRecipient.name}: ${err.message}`, `[SEND ERROR] Delivery to ${page.matchedRecipient.name} failed: ${err.message}`), "error");
        updatedPages[i] = {
          ...page,
          status: "send_error",
          errorMessage: err.message || dos("No se pudo enviar el correo de Gmail.", "The Gmail message couldn't be sent."),
        };
      }

      setPages([...updatedPages]);
    }

    setIsDelivering(false);
    const successCount = updatedPages.filter((p) => p.status === "sent").length;
    addLog(dos(`Resumen final: ${successCount} correos despachados con éxito.`, `Summary. Emails sent: ${successCount}.`), "success");
    triggerBanner("success", dos(`¡Proceso completado! Se enviaron con éxito ${successCount} correos de Gmail.`, `Done! Gmail messages sent: ${successCount}.`));
    fetchCuenta(); // Tarea 10: el saldo/vencimiento se refresca despues de cada lote.
  };

  // Drag over handler for visuals
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  // Filter queue recipients to show match lists easily
  const filteredRecipients = recipients.filter((rec) => {
    if (!queueFilter) return true;
    const q = queueFilter.toLowerCase();
    return rec.name.toLowerCase().includes(q) || rec.email.toLowerCase().includes(q);
  });

  // Banner persistente del regreso de Mercado Pago (G5, NO-GO del REVISOR_EXTERNO_LAP sobre la
  // Tarea 10, 2026-10-05): se calcula ANTES del `if (needsAuth)` de abajo para poder pintarse
  // tambien ahi. Antes, ese `return <LandingPage/>` salia antes de donde vivia este bloque y el
  // usuario nunca lo veia al volver del pago con la pagina recien cargada (needsAuth=true porque
  // se perdio el access token de Gmail en memoria, aunque la sesion de Firebase siga viva).
  const pagoBanner = pagoEstado && (
    <div
      className={`mx-6 mt-4 rounded-lg border px-4 py-3 flex items-center gap-2 text-xs font-semibold ${
        pagoEstado === "activo"
          ? "bg-[#061C14] border-emerald-500/50 text-emerald-100"
          : pagoEstado === "rechazado"
          ? "bg-[#1C0606] border-rose-500/50 text-rose-100"
          : pagoEstado === "revision" || pagoEstado === "sin_sesion"
          ? "bg-[#1C1606] border-amber-500/50 text-amber-100"
          : "bg-[#06101C] border-blue-500/50 text-blue-100"
      }`}
    >
      {pagoEstado === "confirmando" && <Loader2 className="w-4 h-4 shrink-0 animate-spin" />}
      {pagoEstado === "activo" && <CheckCircle2 className="w-4 h-4 shrink-0" />}
      {(pagoEstado === "revision" || pagoEstado === "rechazado" || pagoEstado === "sin_sesion") && (
        <AlertCircle className="w-4 h-4 shrink-0" />
      )}
      <span>
        {translations[language][
          pagoEstado === "confirmando"
            ? "pagoConfirmando"
            : pagoEstado === "activo"
            ? "pagoActivo"
            : pagoEstado === "revision"
            ? "pagoRevision"
            : pagoEstado === "sin_sesion"
            ? "pagoSinSesion"
            : "pagoRechazado"
        ]}
      </span>
    </div>
  );

  if (legalRoute === "terminos") {
    return (
      <LegalPage
        theme={theme}
        titulo="Términos y Condiciones"
        markdown={terminosMd}
        onBack={handleNavigateToHome}
        onNavigateOtra={handleNavigateToPrivacidad}
        tituloOtra="Política de Privacidad"
      />
    );
  }

  if (legalRoute === "privacidad") {
    return (
      <LegalPage
        theme={theme}
        titulo="Política de Privacidad"
        markdown={privacidadMd}
        onBack={handleNavigateToHome}
        onNavigateOtra={handleNavigateToTerminos}
        tituloOtra="Términos y Condiciones"
      />
    );
  }

  // Texto T11 canonico (docs/legal/textos-checkout.md v1.3), compartido con el servidor
  // (`shared/textosCasillas.ts`, correccion GRAVE 3(c)/vuelta 31: antes vivia duplicado aqui con
  // `reemplazarPlaceholdersProveedor`, y el servidor nunca reconstruia el mismo texto). El nombre
  // legal del proveedor NUNCA se hardcodea en este archivo versionado: se sustituye con
  // `VITE_PROVEEDOR_NOMBRE` del build; sin esa variable, queda "[dato pendiente]" (nunca se
  // inventa). Se calcula ANTES del `if (needsAuth)` de abajo porque GRAVE 3(c) exige mostrar la
  // casilla de autorizacion EN LA LANDING, antes del boton de login.
  const textoAutorizacionDatos = textoAutorizacionDatosCompartido(language, import.meta.env.VITE_PROVEEDOR_NOMBRE);
  // O2 (Dictamen Abogado_LAP ronda 5, 2026-10-06): texto de la SEGUNDA casilla (aceptacion de los
  // Terminos y Condiciones), tambien ANTES del boton "Entrar con Google" — mismo motivo que la de
  // arriba: se calcula aqui porque LandingPage la necesita antes de cualquier login.
  const textoAceptacionTerminosUso = textoAceptacionTerminosUsoCompartido(language);

  if (needsAuth) {
    // La landing V2 es la de todos; `?landing=1` sirve la original (salida de emergencia).
    // Si la V2 falla (render o carga del chunk), LandingBoundary muestra la original.
    const landingProps = {
      language,
      setLanguage,
      theme,
      setTheme,
      onStart: handleLogin,
      onViewPrivacy: handleNavigateToPrivacidad,
      onViewTerminos: handleNavigateToTerminos,
      isLoggingIn,
      textoAutorizacionDatos,
      aceptaAutorizacionDatos,
      onToggleAceptaAutorizacionDatos: setAceptaAutorizacionDatos,
      textoAceptacionTerminosUso,
      aceptaTerminosUso,
      onToggleAceptaTerminosUso: setAceptaTerminosUso,
    };
    const usarV2 = new URLSearchParams(window.location.search).get("landing") !== "1";
    return (
      <>
        {pagoBanner}
        {usarV2 ? (
          <LandingBoundary fallback={<LandingPage {...landingProps} />}>
            <React.Suspense fallback={null}>
              <LandingPageV2 {...landingProps} />
            </React.Suspense>
          </LandingBoundary>
        ) : (
          <LandingPage {...landingProps} />
        )}
      </>
    );
  }

  const isDark = theme === "dark";

  const bgMain = isDark ? "bg-[#0B0C0E] text-[#D1D5DB]" : "bg-[#F3F4F6] text-[#374151]";
  const bgHeader = isDark ? "bg-[#0F1115] border-[#2D2F36]" : "bg-white border-gray-200 shadow-sm";
  const bgCard = isDark ? "bg-[#16181D] border-[#2D2F36]" : "bg-white border-gray-200 shadow-sm text-[#374151]";
  const bgInput = isDark ? "bg-[#0B0C0E] border-[#2D2F36] text-white" : "bg-white border-gray-300 text-gray-900";
  const textTitle = isDark ? "text-white" : "text-[#1F2937]";
  const textMuted = isDark ? "text-slate-400" : "text-slate-500";
  const borderCol = isDark ? "border-[#2D2F36]" : "border-gray-200";

  return (
    <div className={`min-h-screen flex flex-col font-sans select-none antialiased transition-colors duration-300 ${bgMain}`}>
      {/* Dynamic Status / Floating Banner */}
      <AnimatePresence>
        {banner && (
          <motion.div
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 py-3 px-6 rounded-lg shadow-2xl flex items-center gap-3 max-w-lg border ${
              banner.type === "success"
                ? "bg-[#061C14] border-emerald-500/50 text-emerald-100 shadow-emerald-950/20"
                : banner.type === "error"
                ? "bg-[#1C0606] border-rose-500/50 text-rose-100 shadow-rose-950/20"
                : "bg-[#06101C] border-blue-500/50 text-blue-100 shadow-blue-950/20"
            }`}
          >
            {banner.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            )}
            <span className="text-xs font-semibold">{verTexto(banner.msg, language)}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pantalla de confirmación "página -> nombre -> correo" ANTES de enviar (Tarea 15,
          requisito A.2, 2026-10-06): antes, el único paso era un `window.confirm` generico sin
          mostrar a quién le llegaba cada certificado. Solo el botón "Confirmar y enviar" de aquí
          dispara `ejecutarEnvioMasivoConfirmado`. */}
      <AnimatePresence>
        {confirmandoEnvio && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-lg rounded-2xl border p-6 max-h-[85vh] flex flex-col ${
                isDark ? "bg-[#13151F] border-[#222530] text-white" : "bg-white border-gray-200 text-gray-900"
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                <Mail className="w-5 h-5 text-indigo-500 shrink-0" />
                <h2 className="text-sm font-extrabold">{tx("Confirma el envío antes de continuar", "Confirm the send before continuing")}</h2>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                {tx(
                  "Revisa que cada certificado vaya al correo correcto (Términos y Condiciones, sección 13.3). Esta lista es definitiva. Correos reales que se enviarán desde tu cuenta de Gmail al confirmar:",
                  "Check that each certificate goes to the right email (Terms and Conditions, section 13.3). This list is final. Real emails that will be sent from your Gmail account when you confirm:"
                )}{" "}
                <strong>{pages.filter((p) => p.matchedRecipient !== null).length}</strong>.
              </p>
              <div className="overflow-y-auto flex-1 border border-dashed border-slate-500/30 rounded-lg mb-4">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-[#16181D] text-[9px] uppercase text-slate-400">
                    <tr>
                      <th className="p-2 pl-3">{tx("Página", "Page")}</th>
                      <th className="p-2">{tx("Destinatario", "Recipient")}</th>
                      <th className="p-2 pr-3">{tx("Correo", "Email")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pages
                      .filter((p) => p.matchedRecipient !== null)
                      .map((p) => (
                        <tr key={p.pageIndex} className="border-t border-[#2D2F36]/40">
                          <td className="p-2 pl-3 font-mono">{p.pageIndex}</td>
                          <td className="p-2">{p.matchedRecipient!.name}</td>
                          <td className="p-2 pr-3 truncate">{p.matchedRecipient!.email}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-3 justify-end shrink-0">
                <button
                  onClick={() => {
                    addLog(dos("Envío masivo abortado por el usuario.", "Bulk send canceled by the user."), "warning");
                    setConfirmandoEnvio(false);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-bold border border-[#2D2F36] hover:bg-white/5 transition-colors"
                >
                  {tx("Cancelar", "Cancel")}
                </button>
                <button
                  onClick={ejecutarEnvioMasivoConfirmado}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] text-white flex items-center gap-1.5 hover:opacity-95 transition-opacity"
                >
                  <Send className="w-3.5 h-3.5" />
                  {tx("Confirmar y enviar", "Confirm and send")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Aviso de autorización de datos ANTES del primer uso (Tarea 15, requisito B.3, Ley 1581,
          2026-10-06): casilla sin marcar + botón "Continuar", texto canónico T11. El servidor
          (POST /api/lote/iniciar) vuelve a exigirla aunque este aviso se cierre sin aceptar. */}
      <AnimatePresence>
        {necesitaAutorizarDatos && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-2xl border p-6 ${
                isDark ? "bg-[#13151F] border-[#222530] text-white" : "bg-white border-gray-200 text-gray-900"
              }`}
            >
              <div className="flex items-center gap-2 mb-3">
                <Shield className="w-5 h-5 text-indigo-500 shrink-0" />
                <h2 className="text-sm font-extrabold">
                  {language === "en" ? "Authorize your data before continuing" : "Autoriza tus datos antes de continuar"}
                </h2>
              </div>
              <label className="flex items-start gap-2.5 text-xs leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={aceptaAutorizacionDatos}
                  onChange={(e) => setAceptaAutorizacionDatos(e.target.checked)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  {textoAutorizacionDatos}{" "}
                  <button
                    type="button"
                    onClick={handleNavigateToPrivacidad}
                    className="text-indigo-400 underline font-semibold"
                  >
                    {language === "en" ? "Privacy Policy" : "Política de Privacidad"}
                  </button>
                  .
                </span>
              </label>
              <button
                onClick={handleAutorizarDatos}
                disabled={!aceptaAutorizacionDatos || autorizandoDatos}
                className="w-full mt-5 py-2.5 rounded-lg text-xs font-bold bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] text-white flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-95 transition-opacity"
              >
                {autorizandoDatos ? <Loader2 className="w-4 h-4 animate-spin" /> : (language === "en" ? "Continue" : "Continuar")}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Aviso de aceptacion de los Terminos y Condiciones ANTES del primer uso (O2, Dictamen
          Abogado_LAP ronda 5, 2026-10-06, Alto): mismo patron EXACTO que el aviso de autorizacion
          de datos de arriba, para usuarios con sesion ya iniciada ANTES de que esta casilla
          existiera. El servidor (POST /api/lote/iniciar y /api/mercadopago/create-preference)
          vuelve a exigirla (403 motivo "terminos") aunque este aviso se cierre sin aceptar. */}
      <AnimatePresence>
        {necesitaAceptarTerminosUso && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-2xl border p-6 ${
                isDark ? "bg-[#13151F] border-[#222530] text-white" : "bg-white border-gray-200 text-gray-900"
              }`}
            >
              <div className="flex items-center gap-2 mb-3">
                <Shield className="w-5 h-5 text-indigo-500 shrink-0" />
                <h2 className="text-sm font-extrabold">
                  {language === "en" ? "Accept the Terms before continuing" : "Acepta los Términos antes de continuar"}
                </h2>
              </div>
              <label className="flex items-start gap-2.5 text-xs leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={aceptaTerminosUso}
                  onChange={(e) => setAceptaTerminosUso(e.target.checked)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  {textoAceptacionTerminosUso}{" "}
                  <button
                    type="button"
                    onClick={handleNavigateToTerminos}
                    className="text-indigo-400 underline font-semibold"
                  >
                    {language === "en" ? "Terms and Conditions" : "Términos y Condiciones"}
                  </button>
                  .
                </span>
              </label>
              <button
                onClick={handleAceptarTerminosUso}
                disabled={!aceptaTerminosUso || aceptandoTerminosUso}
                className="w-full mt-5 py-2.5 rounded-lg text-xs font-bold bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] text-white flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-95 transition-opacity"
              >
                {aceptandoTerminosUso ? <Loader2 className="w-4 h-4 animate-spin" /> : (language === "en" ? "Continue" : "Continuar")}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Primary Header with High-Density Layout */}
      <header className={`flex justify-between items-center border-b pb-4 px-6 py-4 transition-colors duration-300 ${bgHeader}`}>
        <div className="flex items-center gap-4">
          <LogoMark className="w-10 h-10" />
          <div>
            <h1 className={`text-base font-extrabold tracking-tight ${textTitle}`}>CertiSend Pro</h1>
            <p className="text-[10px] text-indigo-500 uppercase tracking-wider font-mono">
              {translations[language].tagline}
            </p>
          </div>
        </div>

        {/* Real Status Badges */}
        <div className="hidden lg:flex items-center gap-3">
          {/* Workspace language and theme controls */}
          <div className={`flex items-center gap-1 border rounded-lg p-1 mr-2 ${borderCol}`}>
            <button
              onClick={() => setLanguage(language === "es" ? "en" : "es")}
              className={`px-2 py-1 rounded-md flex items-center gap-1 text-[10px] font-bold transition-colors ${
                isDark ? "hover:bg-[#1D2130] text-gray-300" : "hover:bg-gray-100 text-gray-700"
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-blue-500" />
              <span>{language === "es" ? "EN" : "ES"}</span>
            </button>
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className={`p-1 rounded-md transition-colors ${
                isDark ? "hover:bg-[#1D2130] text-yellow-400" : "hover:bg-gray-100 text-slate-700"
              }`}
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
            <div className={`w-2 h-2 rounded-full ${isCanvaConnected ? "bg-emerald-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" : "bg-slate-600"}`}></div>
            <span className="text-[10px] font-mono">Canva: {isCanvaConnected ? "Connected" : "Idle"}</span>
          </div>

          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
            <div className={`w-2 h-2 rounded-full ${isSheetsLinked ? "bg-emerald-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" : "bg-slate-600"}`}></div>
            <span className="text-[10px] font-mono">G-Sheets: {isSheetsLinked ? "Linked" : "Disconnected"}</span>
          </div>

          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
            <div className={`w-2 h-2 rounded-full ${isGmailActive ? "bg-emerald-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" : "bg-slate-600"}`}></div>
            <span className="text-[10px] font-mono">Gmail: {isGmailActive ? "Active" : "Locked"}</span>
          </div>

          {!needsAuth && user && !user.isGuest && cuenta && (() => {
            const estadoPlan = formatearEstadoPlan(cuenta, language);
            return (
              <>
                <div
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}
                  title={estadoPlan.nota || ""}
                >
                  <Shield className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="text-[10px] font-mono">{estadoPlan.titulo}</span>
                </div>
                {/* H8: gratis restantes cuando el titulo ya es el de un plan pagado. */}
                {estadoPlan.gratisTexto && (
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[10px] font-mono">{estadoPlan.gratisTexto}</span>
                  </div>
                )}
                {/* Paso 16B: el saldo de "Pago por uso" se muestra APARTE del Paquete (las dos
                    fuentes son independientes y acumulables entre si — nunca una sustituye a la
                    otra en "Mi plan"). */}
                {estadoPlan.saldoPorUsoTexto && (
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors ${isDark ? "bg-[#16181D] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
                    <Coins className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[10px] font-mono">{estadoPlan.saldoPorUsoTexto}</span>
                  </div>
                )}
              </>
            );
          })()}

          {!needsAuth && user && (
            <div className={`flex items-center gap-2.5 px-3 py-1 rounded-md transform scale-95 origin-right ${isDark ? "bg-[#1A1D24] border border-[#2D2F36]" : "bg-gray-50 border border-gray-200"}`}>
              {user.photoURL && <img src={user.photoURL} referrerPolicy="no-referrer" className="w-4 h-4 rounded-full" alt="User" />}
              <span className="text-[10px] font-mono font-medium max-w-[100px] truncate">{user.displayName}</span>
              <button onClick={handleLogout} title={tx("Cerrar sesión", "Sign out")} className="text-slate-400 hover:text-rose-400 p-0.5">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Regreso de Mercado Pago (Tarea 10, 2026-10-05): estado del sondeo contra /api/cuenta.
          El exito NUNCA lo decide la URL (?pago=ok): solo decidirEstadoSondeo, con la respuesta
          real del servidor, puede marcar "activo". Persiste hasta resolverse (no es el banner
          que se autodescarta a los 6s). Variable `pagoBanner` definida arriba (G5: se pinta
          tambien cuando needsAuth es true, antes de este punto). */}
      {pagoBanner}

      {/* Main Workspace Grid - High-Density columns Arrangement */}
      {needsAuth ? (
        <div className="flex-1 flex items-center justify-center p-6 bg-[#0B0C0E]">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#16181D] p-8 max-w-sm w-full rounded-xl border border-[#2D2F36] text-center shadow-2xl"
          >
            <div className="w-14 h-14 rounded-xl bg-gradient-to-tr from-[#2563EB] to-[#8B5CF6] mx-auto flex items-center justify-center mb-5 shadow-lg shadow-[#8B5CF6]/10">
              <Mail className="w-6 h-6 text-white" />
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight mb-2">Conecta con tu Cuenta Google</h2>
            <p className="text-xs text-[#9CA3AF] mb-6 leading-relaxed">
              Inicia sesión con Google para conceder permisos y poder leer tu listado en Sheets y enviar los correos por tu cuenta de Gmail.
            </p>

            <button
              onClick={handleLogin}
              className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] hover:opacity-95 text-white text-xs font-bold py-2.5 px-4 rounded-lg shadow-md transition-opacity"
              id="google-signin-btn"
              disabled={isLoggingIn}
            >
              {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
              <span>Iniciar Sesión con Google</span>
            </button>
          </motion.div>
        </div>
      ) : (
        <main className="flex-1 grid grid-cols-12 gap-6 p-6 min-h-0 overflow-auto">
          {/* LEFT PANEL (Col span 3): Sources & Direct Canva Connection */}
          <section className="col-span-12 xl:col-span-3 flex flex-col gap-6">
            {/* STEP 1: Google Sheets Setup */}
            <div className="bg-[#16181D] border border-[#2D2F36] rounded-xl p-4 flex flex-col gap-3.5">
              <div className="flex items-center gap-2 pb-2.5 border-b border-[#2D2F36]">
                <FileSpreadsheet className="w-4 h-4 text-[#60A5FA]" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">{tx("1. Destinatarios (G-Sheets)", "1. Recipients (G-Sheets)")}</h3>
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-[#9CA3AF] uppercase font-semibold">{tx("Enlace del Google Sheet:", "Google Sheet link:")}</span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder={tx("Pegar link del navegador...", "Paste the browser link...")}
                      value={spreadsheetUrl}
                      onChange={(e) => setSpreadsheetUrl(e.target.value)}
                      className="flex-1 bg-[#0B0C0E] border border-[#2D2F36] rounded px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-[#8B5CF6] font-sans"
                    />
                    <button
                      onClick={handleLoadSpreadsheet}
                      disabled={isLoadingSheet}
                      className="bg-[#1C1E24] hover:bg-[#252830] text-white border border-[#2D2F36] text-[11px] px-2.5 rounded font-mono flex items-center gap-1 shrink-0"
                    >
                      {isLoadingSheet ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {sheetError && (
                  <div className="bg-[#1C0606] border border-rose-900/40 text-rose-300 text-[10px] p-2 rounded flex items-start gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                    <span>{verTexto(sheetError, language)}</span>
                  </div>
                )}

                {tabs.length > 0 && (
                  <div className="space-y-2 border-t border-[#2D2F36] pt-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] text-[#9CA3AF] uppercase font-semibold">{tx("Seleccionar pestaña:", "Select tab:")}</span>
                      <select
                        value={selectedTab}
                        onChange={(e) => setSelectedTab(e.target.value)}
                        className="bg-[#0B0C0E] border border-[#2D2F36] rounded p-1.5 text-xs text-white font-mono"
                      >
                        {tabs.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    {headers.length > 0 && (
                      <div className="bg-[#0B0C0E] p-2.5 rounded border border-[#2D2F36] space-y-2 text-xs">
                        <span className="text-[10px] font-bold text-[#9CA3AF] block uppercase tracking-wider">{tx("Mapeo de Datos", "Data mapping")}</span>
                        
                        <div className="space-y-1.5">
                          <div className="flex flex-col gap-0.5">
                            <label className="text-[9px] text-slate-400 font-mono">{tx("COLUMNA DE NOMBRE:", "NAME COLUMN:")}</label>
                            <select
                              value={selectedNameCol}
                              onChange={(e) => setSelectedNameCol(Number(e.target.value))}
                              className="bg-[#16181D] border border-[#2D2F36] text-[11px] text-[#60A5FA] font-mono rounded px-1.5 py-1"
                            >
                              {headers.map((h, i) => (
                                <option key={i} value={i}>
                                  Col {i + 1}: {h || tx("(Vacío)", "(Empty)")}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-col gap-0.5">
                            <label className="text-[9px] text-slate-400 font-mono">{tx("COLUMNA DE CORREO:", "EMAIL COLUMN:")}</label>
                            <select
                              value={selectedEmailCol}
                              onChange={(e) => setSelectedEmailCol(Number(e.target.value))}
                              className="bg-[#16181D] border border-[#2D2F36] text-[11px] text-[#8B5CF6] font-mono rounded px-1.5 py-1"
                            >
                              {headers.map((h, i) => (
                                <option key={i} value={i}>
                                  Col {i + 1}: {h || tx("(Vacío)", "(Empty)")}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* STEP 2: Canva Connect and PDF Importer */}
            <div className="bg-[#16181D] border border-[#2D2F36] rounded-xl p-4 flex flex-col gap-3.5 flex-1 min-h-0">
              <div className="flex items-center gap-2 pb-2.5 border-b border-[#2D2F36]">
                <FileText className="w-4 h-4 text-[#8B5CF6]" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">{tx("2. Importar Certificados", "2. Import Certificates")}</h3>
              </div>

              {/* Toggle Switch */}
              <div className="grid grid-cols-2 bg-[#0B0C0E] p-1 rounded-lg border border-[#2D2F36]">
                <button
                  onClick={() => setActiveUploadTab("upload")}
                  className={`text-[10px] font-bold uppercase py-1 px-2 rounded font-mono transition-all ${
                    activeUploadTab === "upload" ? "bg-[#1A1D24] text-[#60A5FA] shadow" : "text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {tx("Subir PDF", "Upload PDF")}
                </button>
                <button
                  onClick={() => setActiveUploadTab("canva")}
                  className={`text-[10px] font-bold uppercase py-1 px-2 rounded font-mono transition-all ${
                    activeUploadTab === "canva" ? "bg-[#1A1D24] text-[#8B5CF6] shadow" : "text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {tx("Conectar Canva", "Connect Canva")}
                </button>
              </div>

              {activeUploadTab === "upload" ? (
                // Manual Upload Block
                <div className="flex flex-col gap-3 flex-1 min-h-0">
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => {
                      const input = document.createElement("input");
                      input.type = "file";
                      input.accept = "application/pdf";
                      input.onchange = (e: any) => {
                        if (e.target.files && e.target.files[0]) {
                          handleFileChange(e.target.files[0]);
                        }
                      };
                      input.click();
                    }}
                    className={`border-2 border-dashed rounded-lg p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors flex-1 min-h-[140px] max-h-[220px] ${
                      isDragging
                        ? "border-[#8B5CF6] bg-[#8B5CF6]/5"
                        : pdfFile
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : "border-[#2D2F36] hover:border-slate-500 bg-[#0B0C0E]"
                    }`}
                  >
                    <FileText className={`w-8 h-8 mb-2 ${pdfFile ? "text-emerald-400" : "text-slate-500"}`} />
                    {pdfFile ? (
                      <div className="overflow-hidden w-full px-2">
                        <span className="text-[11px] font-semibold text-white block truncate">
                          {pdfFile.name}
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {(pdfFile.size / (1024 * 1024)).toFixed(2)} MB
                        </span>
                      </div>
                    ) : (
                      <div className="px-2">
                        <span className="text-[11px] font-medium text-slate-300 block">
                          {tx("Suelte el PDF de Canva aquí o explore", "Drop your Canva PDF here or browse")}
                        </span>
                        <span className="text-[9px] text-slate-500 block mt-1">
                          {tx("Admite lote consolidado multi-página en PDF estándar", "One standard PDF with all the pages")}
                        </span>
                      </div>
                    )}
                  </div>

                  {pdfError && (
                    <div className="bg-[#1C0606] border border-rose-900/30 text-[#FB7185] text-[10px] p-2.5 rounded flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{verTexto(pdfError, language)}</span>
                    </div>
                  )}

                  {pdfFile && pages.length === 0 && (
                    <button
                      onClick={() => handleSplitPDF()}
                      disabled={isSplitting}
                      className="w-full bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] hover:opacity-95 text-white font-bold text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all mt-auto"
                    >
                      {isSplitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{tx("Segmentando PDF...", "Splitting PDF...")}</span>
                        </>
                      ) : (
                        <>
                          <Layers className="w-3.5 h-3.5" />
                          <span>{tx("Segmentar Certificados", "Split certificates")}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                // Live Canva Direct Connect API Integration
                <div className="flex flex-col gap-3 flex-1 min-h-0">
                  <div className="bg-[#0B0C0E] border border-[#2D2F36] p-3 rounded-lg flex flex-col gap-2.5">
                    <div className="flex flex-col gap-1">
                      <span className="text-[9px] text-[#9CA3AF] uppercase font-bold tracking-wider font-mono">1. Canva Link / Edit URL</span>
                      <input
                        type="text"
                        placeholder="https://www.canva.com/design/DA.../edit"
                        value={canvaUrlOrId}
                        onChange={(e) => setCanvaUrlOrId(e.target.value)}
                        className="bg-[#16181D] border border-[#2D2F36] rounded p-1.5 text-[11px] text-white focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] text-[#9CA3AF] uppercase font-bold tracking-wider font-mono">2. Access Token (canva.dev)</span>
                        <div className="relative group/help">
                          <HelpCircle className="w-3.5 h-3.5 text-slate-500 hover:text-slate-300 cursor-help" />
                          <div className="invisible group-hover/help:visible absolute bottom-5 right-0 w-48 bg-[#1A1C22] text-[9px] text-slate-300 p-2 rounded-lg border border-[#2D2F36] shadow-2xl z-20">
                            {tx("Crea una integración gratis en Canva Developers, obtén tu Token de Acceso e ingrésalo para automatizar al instante.", "Create a free integration in Canva Developers, get your access token and enter it here.")}
                          </div>
                        </div>
                      </div>
                      <input
                        type="password"
                        placeholder={tx("Token de Acceso de Canva...", "Canva access token...")}
                        value={canvaToken}
                        onChange={(e) => setCanvaToken(e.target.value)}
                        className="bg-[#16181D] border border-[#2D2F36] rounded p-1.5 text-[11px] text-white focus:outline-none placeholder:text-slate-700 font-mono"
                      />
                    </div>

                    <button
                      onClick={handleCanvaDirectConnect}
                      disabled={isConnectingCanva}
                      className="w-full bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] text-white text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 hover:opacity-95"
                    >
                      {isConnectingCanva ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{tx("Descargando de Canva...", "Downloading from Canva...")}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{tx("Conectar y descargar PDF", "Connect & download PDF")}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Manual guidelines in case they are not technical as helper */}
                  <div className="bg-gradient-to-br from-[#1A1D24] to-[#121419] p-2.5 rounded-lg border border-[#2D2F36] text-[10px] space-y-1.5 mt-auto">
                    <span className="text-[#60A5FA] font-bold block uppercase tracking-wider font-mono">{tx("¿No tienes clave de desarrollador?", "No developer key?")}</span>
                    <p className="text-[#9CA3AF] leading-relaxed">
                      {tx("¡No te preocupes! Canva te permite descargar todas tus páginas en 2 clics:", "No problem. Canva lets you download all your pages in 2 clicks:")}{" "}
                      {tx("Click en", "Click")} <b>{tx("Compartir", "Share")}</b> → <b>{tx("Descargar", "Download")}</b> → {tx("Elige", "Choose")} <b>{tx('"PDF Estándar"', '"PDF Standard"')}</b>.{" "}
                      {tx("Luego, súbelo en la pestaña de la izquierda para tener todos ordenados.", "Then upload it in the tab on the left.")}
                    </p>
                  </div>
                </div>
              )}

              {pages.length > 0 && (
                <div className="bg-[#0B0C0E] border border-[#2D2F36] p-2 rounded flex items-center justify-between text-[11px] font-mono mt-auto">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span className="text-slate-300"><b>{pages.length}</b> {tx("pág extraídas", "pages extracted")}</span>
                  </div>
                  <button
                    onClick={() => {
                      setPdfFile(null);
                      setPdfBase64(null);
                      setPages([]);
                      setSessionId(null);
                      sessionIdRef.current = null;
                    }}
                    className="text-[10px] text-slate-400 hover:text-rose-400 bg-[#16181D] px-2 py-0.5 rounded border border-[#2D2F36]"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* MIDDLE DISPLAY (Col span 6): Live Execution Monitor & Email Designer */}
          <section className="col-span-12 xl:col-span-6 flex flex-col gap-6 min-h-0">
            {/* Live Execution Monitor Dashboard Block */}
            <div className="bg-[#16181D] border border-[#2D2F36] rounded-xl flex flex-col min-h-[220px] max-h-[300px] overflow-hidden">
              <div className="p-3 border-b border-[#2D2F36] flex justify-between items-center bg-[#0F1115]">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#60A5FA]" />
                  <span className="text-xs font-bold text-white uppercase tracking-wider font-mono">{tx("Monitor de Ejecución en Vivo", "Live Activity Monitor")}</span>
                </div>
                {isProcessingAI || isDelivering ? (
                  <span className="px-2 py-0.5 bg-indigo-600/30 border border-indigo-400/40 text-[#A5B4FC] text-[9px] font-bold rounded animate-pulse font-mono">
                    {tx("PROCESANDO LOTE", "PROCESSING BATCH")}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold rounded font-mono">
                    READY
                  </span>
                )}
              </div>

              {/* Console log list outputs */}
              <div className="flex-1 overflow-y-auto p-4 bg-[#0B0C0E] font-mono text-[10px] leading-relaxed space-y-1 select-text">
                {logs.map((log) => (
                  <div key={log.id} className="flex gap-2">
                    <span className="text-[#6B7280] shrink-0">[{log.time}]</span>
                    <span
                      className={
                        log.type === "success"
                          ? "text-emerald-400 font-medium"
                          : log.type === "error"
                          ? "text-rose-400 font-medium"
                          : log.type === "warning"
                          ? "text-amber-400"
                          : "text-slate-300"
                      }
                    >
                      {verTexto(log.text, language)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Progress bar info */}
              {(isProcessingAI || isDelivering) && (
                <div className="p-3 bg-[#0B0C0E] border-t border-[#2D2F36]">
                  <div className="flex justify-between text-[10px] font-mono mb-1.5">
                    <span className="text-[#9CA3AF]">
                      {isProcessingAI ? tx(`IA Escaneando pág: ${aiStepProgress} de ${pages.length}`, `AI scanning page: ${aiStepProgress} of ${pages.length}`) : tx("Despachando correos masivos...", "Sending emails...")}
                    </span>
                    <span className="text-white font-bold font-mono">
                      {isProcessingAI ? `${Math.round((aiStepProgress / pages.length) * 100)}%` : ""}
                    </span>
                  </div>
                  <div className="w-full bg-[#1A1C21] h-1 rounded-full overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] h-full transition-all duration-300"
                      style={{
                        width: isProcessingAI ? `${(aiStepProgress / pages.length) * 100}%` : "50%"
                      }}
                    ></div>
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Mail content customizer & bulk manual dispatcher */}
            <div className="bg-[#16181D] border border-[#2D2F36] rounded-xl p-4 flex flex-col gap-4 flex-1 min-h-0">
              <div className="flex items-center gap-2 pb-2 border-b border-[#2D2F36]">
                <Mail className="w-4 h-4 text-[#60A5FA]" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">{tx("3. Diseñador de Correo Electrónico", "3. Email Designer")}</h3>
              </div>

              <div className="flex flex-col gap-3 flex-1 overflow-y-auto pr-1">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-[#9CA3AF] uppercase font-semibold">{tx("Asunto del Correo:", "Email subject:")}</span>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder={tx("ej. Tu Certificado de Participación", "e.g. Your Certificate of Participation")}
                    className="bg-[#0B0C0E] border border-[#2D2F36] rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                  />
                  <div className="flex justify-between text-[9px] text-slate-500 mt-0.5">
                    <span>{tx("Admite el marcador dinámico {Nombre} para personalizar", "Use the {Nombre} placeholder to add the recipient's name")}</span>
                    <span className="font-mono text-slate-600">Gmail MIME</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1 flex-1 min-h-[140px]">
                  <span className="text-[10px] text-[#9CA3AF] uppercase font-semibold">{tx("Cuerpo del Correo (HTML básico permitido):", "Email body (basic HTML allowed):")}</span>
                  <textarea
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    placeholder={tx("Escribe tu mensaje interactivo aquí...", "Write your message here...")}
                    className="flex-1 bg-[#0B0C0E] border border-[#2D2F36] rounded p-3 text-xs text-white focus:outline-none focus:border-[#8B5CF6] font-sans resize-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 bg-[#0B0C0E] p-2 rounded border border-[#2D2F36] text-[10px]">
                  <Info className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span className="text-[#9CA3AF]">{tx("Sustituciones automáticas por destinatario:", "Replaced automatically for each recipient:")}</span>
                  <span className="bg-[#16181D] text-[#60A5FA] px-1 rounded font-mono">{"{Nombre}"}</span>
                  <span className="text-slate-500">{tx("e", "and")}</span>
                  <span className="bg-[#16181D] text-[#8B5CF6] px-1 rounded font-mono">{"{Correo}"}</span>
                </div>
              </div>

              {/* Interactive audit match display in card grids */}
              {pages.length > 0 && (
                <div className="border-t border-[#2D2F36] pt-3 mt-1 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-300 font-semibold uppercase tracking-wider text-[10px]">{tx("Visor de Asociación de Certificados:", "Certificate Matching:")}</span>
                    <button
                      onClick={handleRunAIScan}
                      disabled={isProcessingAI}
                      className="bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] hover:opacity-95 text-white font-bold py-1 px-3 text-[10px] rounded flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      {isProcessingAI ? tx("Escaneando...", "Scanning...") : tx("Intentar Clasificar con IA", "Match with AI")}
                    </button>
                  </div>

                  {/* Horizontal scrolling list of mini pages to keep preview lightweight */}
                  <div className="flex gap-3 overflow-x-auto pb-2 select-text">
                    {pages.map((p) => (
                      <div
                        key={p.pageIndex}
                        className={`p-2.5 bg-[#0B0C0E] rounded-lg border flex-shrink-0 w-[180px] flex flex-col justify-between gap-2 text-xs relative ${
                          p.status === "success" || p.status === "sent"
                            ? "border-emerald-500/30 bg-emerald-505/5"
                            : p.status === "error" || p.status === "send_error"
                            ? "border-[#E11D48]/50 bg-[#E11D48]/5"
                            : "border-[#2D2F36]"
                        }`}
                      >
                        <div className="flex justify-between items-center bg-[#16181D] p-1 rounded">
                          <span className="text-[10px] font-mono font-bold text-slate-400">{tx("PÁG.", "PAGE")} {p.pageIndex}</span>
                          <span className={`text-[8px] font-bold uppercase ${
                            p.status === "sent" 
                              ? "text-emerald-400" 
                              : p.status === "success" 
                              ? "text-emerald-500" 
                              : p.status === "send_error" || p.status === "error"
                              ? "text-rose-400 font-extrabold"
                              : "text-amber-500"
                          }`}>
                            {p.status === "send_error" ? tx("ERROR ENVÍO", "SEND ERROR") : p.status === "error" ? tx("ERROR IA", "AI ERROR") : p.status}
                          </span>
                        </div>

                        <div className="bg-[#16181D] p-1.5 rounded text-center relative overflow-hidden shrink-0">
                          <div className={`absolute top-0 inset-x-0 h-1 ${p.status === "send_error" || p.status === "error" ? "bg-rose-500" : "bg-[#2563EB]"}`}></div>
                          <span className="text-[9px] text-[#9CA3AF] block uppercase tracking-wider font-mono">{tx("Nombre IA", "AI name")}</span>
                          <span className="text-[10px] font-bold text-white block truncate" title={p.extractedName}>
                            {p.extractedName || tx("Pendiente", "Pending")}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] text-slate-500 uppercase block font-mono">{tx("Coincidencia G-Sheet:", "G-Sheet match:")}</label>
                          <select
                            value={p.matchedRecipient ? String(p.matchedRecipient.originalRowIndex) : "__none__"}
                            onChange={(e) => handleManualPairing(p.pageIndex, e.target.value)}
                            className="bg-[#16181D] border border-[#2D2F36] text-[10px] text-white rounded w-full p-1 focus:outline-none focus:border-[#8B5CF6]"
                          >
                            <option value="__none__">{tx("Ninguno (Ignorar)", "None (skip)")}</option>
                            {recipients.map((rec) => (
                              <option key={rec.originalRowIndex} value={String(rec.originalRowIndex)}>
                                {rec.originalRowIndex}. {rec.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {p.errorMessage && (
                          <div className="text-[9px] text-rose-300 bg-[#3B1212]/50 border border-[#E11D48]/25 rounded p-1.5 leading-snug break-words select-text">
                            <span className="font-bold uppercase text-[7px] text-rose-400 block mb-0.5">{tx("Detalle del Error:", "Error details:")}</span>
                            {verTexto(p.errorMessage, language)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* RIGHT PANEL (Col span 3): Recipient Queue Table & Global Actions */}
          <section className="col-span-12 xl:col-span-3 flex flex-col bg-[#16181D] border border-[#2D2F36] rounded-xl overflow-hidden shadow-xl min-h-[400px]">
            <div className="p-4 border-b border-[#2D2F36] bg-[#0F1115] shrink-0">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                <TableProperties className="w-4 h-4 text-[#60A5FA]" />
                {tx("Cola de Destinatarios", "Recipient Queue")} ({recipients.length})
              </h3>
              <input
                type="text"
                placeholder={tx("Buscar destinatario...", "Search recipient...")}
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value)}
                className="w-full mt-2.5 bg-[#0B0C0E] border border-[#2D2F36] text-xs px-2 py-1 rounded placeholder-slate-600 focus:outline-none"
              />
            </div>

            {/* Recipients Queue table with High-Density Layout */}
            <div className="flex-1 overflow-y-auto select-text">
              {recipients.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                  <Database className="w-8 h-8 text-slate-600 mb-2" />
                  <span>{tx("Sin destinatarios cargados.", "No recipients loaded.")}<br />{tx("Por favor conecta tu Google Sheet en el paso 1.", "Connect your Google Sheet in step 1.")}</span>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#16181D] text-[9px] text-[#9CA3AF] uppercase font-mono border-b border-[#2D2F36] z-10">
                    <tr>
                      <th className="p-2.5 pl-3">{tx("Nombre", "Name")}</th>
                      <th className="p-2.5 text-right pr-3">{tx("Estado", "Status")}</th>
                    </tr>
                  </thead>
                  <tbody className="text-[11px] font-sans">
                    {filteredRecipients.map((rec) => {
                      // Check matching status of this recipient (A.1: por originalRowIndex, nunca
                      // por nombre — con homonimos, comparar por nombre siempre mostraba el
                      // estado de la PRIMERA fila con ese nombre para las demas).
                      const matchedPage = pages.find((p) => p.matchedRecipient?.originalRowIndex === rec.originalRowIndex);
                      let statusLabel = tx("ESPERANDO", "WAITING");
                      let statusClass = "text-slate-500";

                      if (matchedPage) {
                        if (matchedPage.status === "sent") {
                          statusLabel = tx("ENVIADO", "SENT");
                          statusClass = "text-[#60A5FA]";
                        } else if (matchedPage.status === "sending") {
                          statusLabel = tx("ENTREGANDO", "SENDING");
                          statusClass = "text-indigo-400 animate-pulse";
                        } else if (matchedPage.status === "send_error") {
                          statusLabel = tx("ERROR ENVÍO", "SEND ERROR");
                          statusClass = "text-rose-400 font-bold";
                        } else {
                          statusLabel = tx("LISTO (OK)", "READY (OK)");
                          statusClass = "text-emerald-400 font-medium";
                        }
                      }

                      return (
                        <tr key={rec.originalRowIndex} className="border-b border-[#2D2F36]/40 hover:bg-[#1C1F26] transition-colors">
                          <td className="p-2.5 pl-3 truncate max-w-[140px]" title={rec.name}>
                            <p className="font-medium text-white truncate">{rec.name}</p>
                            <span className="text-[9px] text-slate-500 font-mono block truncate">{rec.email}</span>
                          </td>
                          <td className={`p-2.5 text-right pr-3 font-mono text-[9px] font-bold ${statusClass}`}>
                            {statusLabel}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Compact overview statistics display at bottom panel */}
            <div className="p-4 bg-[#0B0C0E] border-t border-[#2D2F36] shrink-0 space-y-3">
              <span className="text-[10px] font-bold text-[#9CA3AF] uppercase block font-mono">{tx("Consola de Entrega Masiva", "Bulk Delivery")}</span>
              
              <div className="grid grid-cols-2 gap-2 text-[10px] font-mono bg-[#16181D] p-2.5 rounded border border-[#2D2F36]">
                <div className="flex flex-col">
                  <span className="text-slate-500">{tx("Páginas de Canva:", "Canva pages:")}</span>
                  <span className="text-white font-bold">{pages.length}</span>
                </div>
                <div className="flex flex-col text-right">
                  <span className="text-slate-500">{tx("Emparejados:", "Matched:")}</span>
                  <span className="text-emerald-400 font-bold">{pages.filter((p) => p.matchedRecipient !== null).length}</span>
                </div>
              </div>

              {/* Action Buttons center - User approval explicitly required for emails */}
              <div className="flex flex-col gap-2">
                <button
                  onClick={handleDownloadZIPProducts}
                  disabled={pages.length === 0}
                  className="w-full bg-[#1C1E24] hover:bg-[#252830] border border-[#2D2F36] text-white font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs disabled:opacity-40"
                >
                  <FileDown className="w-4 h-4 text-[#60A5FA]" />
                  <span>{tx("Descargar Lote (ZIP)", "Download Batch (ZIP)")}</span>
                </button>

                <button
                  onClick={handleSendEmails}
                  disabled={isDelivering || isProcessingAI || pages.filter((p) => p.matchedRecipient !== null).length === 0}
                  className="w-full bg-gradient-to-r from-blue-600 to-[#8B5CF6] text-white font-extrabold py-2.5 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs shadow-lg shadow-blue-900/40 hover:opacity-95 disabled:opacity-40"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>{tx("Enviar Correos Masivos", "Send Emails")}</span>
                </button>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Global Metadata Footer information bar */}
      <footer className="shrink-0 border-t border-[#2D2F36] text-[10px] font-mono text-slate-500 py-3.5 px-6 flex justify-between items-center bg-[#0F1115]">
        <div className="flex items-center gap-1.5">
          <span>{tx("Integración con Google Workspace (OAuth 2.0)", "Google Workspace integration (OAuth 2.0)")}</span>
          <span className="text-[#60A5FA]">● Active</span>
        </div>
        <div className="flex items-center gap-4">
          <span>© 2026 CertiSend Pro. {tx("Todos los derechos reservados.", "All rights reserved.")}</span>
          <button
            onClick={handleNavigateToTerminos}
            className="text-slate-400 hover:text-white underline transition-colors cursor-pointer"
          >
            {tx("Términos y Condiciones", "Terms and Conditions")}
          </button>
          <button
            onClick={handleNavigateToPrivacidad}
            className="text-slate-400 hover:text-white underline transition-colors cursor-pointer"
          >
            {tx("Política de Privacidad", "Privacy Policy")}
          </button>
        </div>
      </footer>
    </div>
  );
}
