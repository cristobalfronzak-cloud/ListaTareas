import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Network from 'expo-network';

import { styles } from './App.styles';
import FormularioTarea from './src/components/FormularioTarea';
import BuscadorFiltros from './src/components/BuscadorFiltros';
import TarjetaTarea from './src/components/TarjetaTarea';
import ModalDetalle from './src/components/ModalDetalle';
import PantallaAutenticacion from './src/components/PantallaAutenticacion';
import {
  eliminarTareaDeBase,
  guardarTareaEnBase,
  importarTareasEnBase,
  contarOperacionesPendientes,
  obtenerProximoIntentoPendiente,
  obtenerTareas,
} from './src/storage/tareas';
import {
  conservarFotografia,
  eliminarFotografiaConservada,
} from './src/services/fotografias';
import { seleccionarFotografia as seleccionarFotografiaNativa } from './src/services/seleccionFotografia';
import { obtenerCoordenadasOpcionales } from './src/services/ubicacion';
import { sincronizarOperacionesPendientes, taskApi } from './src/services/taskApi';
import {
  cerrarSesion as eliminarSesionSegura,
  iniciarSesion as iniciarSesionLocal,
  recuperarSesion,
  registrarCuenta,
} from './src/services/autenticacion';

export default function App() {
  const [sesion, setSesion] = useState(null);
  const [cargandoSesion, setCargandoSesion] = useState(true);
  const [errorRecuperacionSesion, setErrorRecuperacionSesion] = useState(null);
  const [cerrandoSesion, setCerrandoSesion] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [prioridad, setPrioridad] = useState('Baja');
  const [fotoUri, setFotoUri] = useState(null);
  const [tareas, setTareas] = useState([]);
  const [editandoId, setEditandoId] = useState(null);
  const [tareaSeleccionada, setTareaSeleccionada] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtroPrioridad, setFiltroPrioridad] = useState('Todas');
  const [cargando, setCargando] = useState(true);
  const [baseLista, setBaseLista] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [importando, setImportando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [conectada, setConectada] = useState(null);
  const [operacionesPendientes, setOperacionesPendientes] = useState(0);
  const [errorSincronizacion, setErrorSincronizacion] = useState(null);
  const operacionEnCurso = useRef(false);
  const sincronizacionEnCurso = useRef(false);
  const conectadaRef = useRef(null);
  const timerReintento = useRef(null);
  const sesionRef = useRef(null);
  sesionRef.current = sesion;

  useEffect(() => {
    let activo = true;
    recuperarSesion()
      .then((sesionRecuperada) => {
        if (!activo) return;
        sesionRef.current = sesionRecuperada;
        setSesion(sesionRecuperada);
      })
      .catch(() => {
        if (activo) {
          setErrorRecuperacionSesion(
            'No se pudo recuperar la sesión segura. Inicia sesión nuevamente.',
          );
        }
      })
      .finally(() => {
        if (activo) setCargandoSesion(false);
      });

    return () => {
      activo = false;
    };
  }, []);

  const establecerSesionAutenticada = (sesionAutenticada) => {
    sesionRef.current = sesionAutenticada;
    setErrorRecuperacionSesion(null);
    setErrorSincronizacion(null);
    setSesion(sesionAutenticada);
  };

  const iniciarSesion = async (correo, contrasena) => {
    establecerSesionAutenticada(await iniciarSesionLocal(correo, contrasena));
  };

  const registrarUsuario = async (correo, contrasena) => {
    establecerSesionAutenticada(await registrarCuenta(correo, contrasena));
  };

  const cerrarSesion = async () => {
    if (cerrandoSesion || guardando || importando) return;
    setCerrandoSesion(true);
    setAviso(null);
    try {
      await eliminarSesionSegura();
      sesionRef.current = null;
      setSesion(null);
      setTareas([]);
      setTareaSeleccionada(null);
      setTitulo('');
      setDescripcion('');
      setPrioridad('Baja');
      setFotoUri(null);
      setEditandoId(null);
      setBusqueda('');
      setFiltroPrioridad('Todas');
      setOperacionesPendientes(0);
      setSincronizando(false);
      setErrorSincronizacion(null);
      setBaseLista(false);
      setAviso(null);
    } catch {
      setAviso({ tipo: 'error', texto: 'No se pudo cerrar la sesión segura. Inténtalo nuevamente.' });
    } finally {
      setCerrandoSesion(false);
    }
  };

  const refrescarConteoPendiente = async () => {
    const usuarioId = sesionRef.current?.id;
    if (!usuarioId) return 0;
    try {
      const cantidad = await contarOperacionesPendientes(usuarioId);
      if (sesionRef.current?.id !== usuarioId) return null;
      setOperacionesPendientes(cantidad);
      return cantidad;
    } catch {
      setErrorSincronizacion('No se pudo leer la cola de sincronización local.');
      return null;
    }
  };

  const programarReintento = async (usuarioId) => {
    if (!usuarioId || sesionRef.current?.id !== usuarioId) return;
    if (timerReintento.current) clearTimeout(timerReintento.current);
    try {
      const proximoIntento = await obtenerProximoIntentoPendiente(usuarioId);
      if (proximoIntento === null || sesionRef.current?.id !== usuarioId) return;

      const demora = Math.max(1000, proximoIntento - Date.now());
      timerReintento.current = setTimeout(() => {
        timerReintento.current = null;
        if (conectadaRef.current === true) void sincronizarCola();
      }, demora);
    } catch {
      setErrorSincronizacion('No se pudo programar el próximo reintento de sincronización.');
    }
  };

  const sincronizarCola = async (forzar = false) => {
    const usuarioId = sesionRef.current?.id;
    if (!usuarioId || sincronizacionEnCurso.current || conectadaRef.current !== true) return null;

    sincronizacionEnCurso.current = true;
    setSincronizando(true);
    try {
      const resultado = await sincronizarOperacionesPendientes(taskApi, { usuarioId, forzar });
      if (sesionRef.current?.id !== usuarioId) return resultado;
      setOperacionesPendientes(resultado.pendientes);
      await programarReintento(usuarioId);
      if (sesionRef.current?.id !== usuarioId) return resultado;
      if (resultado.fallidas > 0) {
        setErrorSincronizacion(`${resultado.fallidas} operación(es) no se pudieron enviar; quedan en la cola local.`);
      } else {
        setErrorSincronizacion(null);
      }
      return resultado;
    } catch (error) {
      if (sesionRef.current?.id !== usuarioId) return null;
      setErrorSincronizacion(error?.message || 'No se pudo procesar la cola de sincronización.');
      await refrescarConteoPendiente();
      return null;
    } finally {
      sincronizacionEnCurso.current = false;
      setSincronizando(false);
      if (sesionRef.current?.id && sesionRef.current.id !== usuarioId && conectadaRef.current === true) {
        setTimeout(() => void sincronizarCola(), 0);
      }
    }
  };

  useEffect(() => {
    let activo = true;

    if (!sesion?.id) {
      setTareas([]);
      setOperacionesPendientes(0);
      setBaseLista(false);
      setCargando(false);
      return () => {
        activo = false;
      };
    }

    setCargando(true);
    setBaseLista(false);

    Promise.all([obtenerTareas(sesion.id), contarOperacionesPendientes(sesion.id)])
      .then(([tareasGuardadas, pendientes]) => {
        if (!activo) return;
        setTareas(tareasGuardadas);
        setOperacionesPendientes(pendientes);
        setBaseLista(true);
      })
      .catch(() => {
        if (activo) {
          setAviso({
            tipo: 'error',
            texto: 'No se pudieron cargar las tareas locales. Intenta reiniciar la aplicación.',
          });
        }
      })
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, [sesion?.id]);

  useEffect(() => {
    if (!sesion?.id) return undefined;
    let activo = true;

    const aplicarEstadoRed = (estado) => {
      if (!activo) return;
      const hayInternet = estado.isConnected === true && estado.isInternetReachable !== false;
      conectadaRef.current = hayInternet;
      setConectada(hayInternet);
      if (hayInternet) {
        void sincronizarCola();
      } else if (timerReintento.current) {
        clearTimeout(timerReintento.current);
        timerReintento.current = null;
      }
    };

    const subscription = Network.addNetworkStateListener(aplicarEstadoRed);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && conectadaRef.current === true) void sincronizarCola();
    });
    Network.getNetworkStateAsync().then(aplicarEstadoRed).catch(() => {
      if (!activo) return;
      conectadaRef.current = false;
      setConectada(false);
    });

    return () => {
      activo = false;
      subscription.remove();
      appStateSubscription.remove();
      if (timerReintento.current) clearTimeout(timerReintento.current);
    };
  }, [sesion?.id]);

  const crearId = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const seleccionarFotografia = async (usarCamara) => {
    const usuarioId = sesionRef.current?.id;
    if (!usuarioId) return;
    setAviso(null);
    try {
      const uri = await seleccionarFotografiaNativa(usarCamara);
      if (sesionRef.current?.id === usuarioId && uri) {
        setFotoUri(uri);
      }
    } catch (error) {
      if (sesionRef.current?.id !== usuarioId) return;
      setAviso({
        tipo: 'error',
        texto: error?.message || 'No se pudo abrir la cámara o la galería. Inténtalo nuevamente.',
      });
    }
  };

  const importarTareas = async () => {
    if (!sesion?.id || !baseLista || importando || operacionEnCurso.current) return;
    if (conectadaRef.current === false) {
      setAviso({ tipo: 'error', texto: 'Se necesita conexión a internet para importar tareas.' });
      return;
    }

    operacionEnCurso.current = true;
    setImportando(true);
    setAviso(null);
    try {
      const tareasExternas = await taskApi.importTasks({ usuarioId: sesion.id });
      const cantidadImportada = await importarTareasEnBase(tareasExternas, sesion.id);
      const tareasActualizadas = await obtenerTareas(sesion.id);
      setTareas(tareasActualizadas);

      setAviso({
        tipo: 'success',
        texto: cantidadImportada > 0
          ? `Se importaron ${cantidadImportada} tareas nuevas. Quedaron guardadas en SQLite.`
          : 'No se agregaron tareas nuevas: las tareas de la API ya estaban importadas.',
      });
    } catch (error) {
      setAviso({
        tipo: 'error',
        texto: error?.message || 'No se pudieron importar las tareas desde la API.',
      });
    } finally {
      operacionEnCurso.current = false;
      setImportando(false);
    }
  };

  const limpiarFormulario = () => {
    setTitulo('');
    setDescripcion('');
    setPrioridad('Baja');
    setFotoUri(null);
    setEditandoId(null);
  };

  const guardarTarea = async () => {
    if (titulo.trim() === '' || descripcion.trim() === '') {
      setAviso({ tipo: 'error', texto: 'Ingresa un título y una descripción para continuar.' });
      return;
    }
    if (!sesion?.id || !baseLista || operacionEnCurso.current) return;

    const tareaAnterior = editandoId
      ? tareas.find((tarea) => tarea.id === editandoId)
      : null;
    if (editandoId && !tareaAnterior) {
      setAviso({ tipo: 'error', texto: 'No se encontró la tarea que intentas editar.' });
      return;
    }

    operacionEnCurso.current = true;
    setGuardando(true);
    setAviso(null);
    let nuevaFotoCreada = null;
    let persistida = false;

    try {
      const esNueva = !tareaAnterior;
      const tareaId = tareaAnterior?.id || crearId();
      const resultadoGps = esNueva
        ? await obtenerCoordenadasOpcionales()
        : { coordenadas: null, advertencia: null };
      const foto = await conservarFotografia(fotoUri, tareaId, sesion.id);
      if (foto.creada) nuevaFotoCreada = foto.uri;

      const tareaGuardada = {
        id: tareaId,
        usuarioId: sesion.id,
        titulo: titulo.trim(),
        descripcion: descripcion.trim(),
        prioridad,
        estado: tareaAnterior?.estado || 'pendiente',
        fechaCreacion: tareaAnterior?.fechaCreacion || new Date().toISOString(),
        fotoUri: foto.uri,
        latitud: esNueva ? resultadoGps.coordenadas?.latitud ?? null : tareaAnterior.latitud,
        longitud: esNueva ? resultadoGps.coordenadas?.longitud ?? null : tareaAnterior.longitud,
      };

      await guardarTareaEnBase(tareaGuardada, tareaAnterior ? 'UPDATE' : 'CREATE');
      persistida = true;

      setTareas((actuales) => {
        const actualizadas = tareaAnterior
          ? actuales.map((tarea) => (tarea.id === tareaGuardada.id ? tareaGuardada : tarea))
          : [tareaGuardada, ...actuales];
        return actualizadas.sort(
          (a, b) => new Date(b.fechaCreacion).getTime() - new Date(a.fechaCreacion).getTime(),
        );
      });
      setTareaSeleccionada((seleccionada) =>
        seleccionada?.id === tareaGuardada.id ? tareaGuardada : seleccionada,
      );
      await refrescarConteoPendiente();
      if (conectadaRef.current === true) await sincronizarCola();

      let mensaje = resultadoGps.advertencia || 'Tarea guardada en el dispositivo.';
      let tipo = resultadoGps.advertencia ? 'warning' : 'success';
      if (tareaAnterior?.fotoUri && tareaAnterior.fotoUri !== tareaGuardada.fotoUri) {
        try {
          await eliminarFotografiaConservada(tareaAnterior.fotoUri, sesion.id);
        } catch {
          mensaje = 'La tarea se guardó, pero no se pudo eliminar la fotografía anterior.';
          tipo = 'warning';
        }
      }

      setAviso({ tipo, texto: mensaje });
      limpiarFormulario();
    } catch (error) {
      if (!persistida && nuevaFotoCreada) {
        try {
          await eliminarFotografiaConservada(nuevaFotoCreada, sesion.id);
        } catch {
          // Mantiene el error de guardado que debe ver el usuario.
        }
      }
      setAviso({
        tipo: 'error',
        texto: error?.message || 'No se pudo guardar la tarea en el dispositivo.',
      });
    } finally {
      operacionEnCurso.current = false;
      setGuardando(false);
    }
  };

  const iniciarEdicion = (tarea) => {
    setAviso(null);
    setTitulo(tarea.titulo);
    setDescripcion(tarea.descripcion);
    setPrioridad(tarea.prioridad || 'Baja');
    setFotoUri(tarea.fotoUri || null);
    setEditandoId(tarea.id);
  };

  const cancelarEdicion = () => {
    limpiarFormulario();
    setAviso(null);
  };

  const eliminarTarea = async (id) => {
    if (!sesion?.id || operacionEnCurso.current) return;
    const tarea = tareas.find((elemento) => elemento.id === id);

    operacionEnCurso.current = true;
    setGuardando(true);
    setAviso(null);
    try {
      await eliminarTareaDeBase(id, sesion.id);
      setTareas((actuales) => actuales.filter((elemento) => elemento.id !== id));
      setTareaSeleccionada((seleccionada) =>
        seleccionada?.id === id ? null : seleccionada,
      );
      if (editandoId === id) limpiarFormulario();
      await refrescarConteoPendiente();
      if (conectadaRef.current === true) await sincronizarCola();

      if (tarea?.fotoUri) {
        try {
          await eliminarFotografiaConservada(tarea.fotoUri, sesion.id);
        } catch {
          setAviso({
            tipo: 'warning',
            texto: 'La tarea se eliminó, pero no se pudo limpiar su archivo de fotografía.',
          });
          return;
        }
      }
      setAviso({ tipo: 'success', texto: 'Tarea eliminada.' });
    } catch (error) {
      setAviso({
        tipo: 'error',
        texto: error?.message || 'No se pudo eliminar la tarea local.',
      });
    } finally {
      operacionEnCurso.current = false;
      setGuardando(false);
    }
  };

  const tareasFiltradas = tareas.filter((tarea) => {
    const coincideTitulo = tarea.titulo.toLowerCase().includes(busqueda.toLowerCase());
    const coincidePrioridad = filtroPrioridad === 'Todas' || tarea.prioridad === filtroPrioridad;
    return coincideTitulo && coincidePrioridad;
  });

  const textoSincronizacion = operacionesPendientes > 0
    ? !conectada
      ? `${operacionesPendientes} operación(es) pendientes en SQLite; esperando conexión.`
      : !taskApi.supportsPersistentSync
        ? `${operacionesPendientes} operación(es) pendientes en SQLite. JSONPlaceholder no persiste escrituras.`
        : sincronizando
          ? `Procesando operaciones pendientes (${operacionesPendientes}).`
          : `${operacionesPendientes} operación(es) pendientes por enviar.`
    : conectada === null
      ? 'Comprobando conexión…'
      : !conectada
        ? 'Sin conexión; no hay operaciones pendientes.'
        : 'No hay operaciones pendientes. JSONPlaceholder se usa sólo para importar.';

  if (cargandoSesion) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={[styles.loadingRow, { flex: 1, justifyContent: 'center' }]}>
          <ActivityIndicator size="small" color="#2563EB" />
          <Text style={styles.loadingText}>Recuperando sesión segura…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!sesion) {
    return (
      <PantallaAutenticacion
        onLogin={iniciarSesion}
        onRegister={registrarUsuario}
        errorInicial={errorRecuperacionSesion}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <View style={styles.headerContainer}>
        <Text style={styles.headerTitle}>Mis Tareas</Text>
        <View style={styles.accountHeader}>
          <Text style={styles.accountEmail} numberOfLines={1}>{sesion.correo}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {tareas.filter((tarea) => tarea.estado === 'pendiente').length} pendientes
              </Text>
            </View>
            <TouchableOpacity
              style={styles.logoutButton}
              onPress={cerrarSesion}
              activeOpacity={0.75}
              disabled={cerrandoSesion || guardando || importando}
            >
              <Text style={styles.logoutButtonText}>
                {cerrandoSesion ? 'Cerrando…' : 'Salir'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <TouchableOpacity
        style={[styles.importButton, (cargando || guardando || importando || !baseLista) && styles.buttonDisabled]}
        onPress={importarTareas}
        activeOpacity={0.8}
        disabled={cargando || guardando || importando || !baseLista}
      >
        {importando ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
        <Text style={styles.importButtonText}>{importando ? 'Importando tareas…' : 'Importar tareas'}</Text>
      </TouchableOpacity>

      <View style={styles.syncPanel}>
        <Text style={styles.syncPanelTitle}>Sincronización offline</Text>
        <Text style={styles.syncPanelText}>{textoSincronizacion}</Text>
        {errorSincronizacion && (
          <Text style={styles.syncPanelError}>{errorSincronizacion}</Text>
        )}
      </View>

      {(cargando || guardando || importando || sincronizando) && (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color="#2563EB" />
          <Text style={styles.loadingText}>
            {cargando
              ? 'Cargando tareas guardadas…'
              : importando
                ? 'Consultando la API…'
                : sincronizando
                  ? 'Revisando operaciones pendientes…'
                  : 'Guardando cambios…'}
          </Text>
        </View>
      )}

      {aviso && (
        <View
          accessibilityRole="alert"
          style={[
            styles.notice,
            aviso.tipo === 'error' && styles.noticeError,
            aviso.tipo === 'warning' && styles.noticeWarning,
            aviso.tipo === 'success' && styles.noticeSuccess,
          ]}
        >
          <Text style={styles.noticeText}>{aviso.texto}</Text>
        </View>
      )}

      <FormularioTarea
        titulo={titulo}
        setTitulo={setTitulo}
        descripcion={descripcion}
        setDescripcion={setDescripcion}
        prioridad={prioridad}
        setPrioridad={setPrioridad}
        fotoUri={fotoUri}
        tomarFotografia={() => seleccionarFotografia(true)}
        elegirFotografia={() => seleccionarFotografia(false)}
        quitarFotografia={() => setFotoUri(null)}
        guardarTarea={guardarTarea}
        editandoId={editandoId}
        cancelarEdicion={cancelarEdicion}
        ocupado={cargando || guardando || importando || !baseLista}
      />

      <BuscadorFiltros
        busqueda={busqueda}
        setBusqueda={setBusqueda}
        filtroPrioridad={filtroPrioridad}
        setFiltroPrioridad={setFiltroPrioridad}
      />

      <FlatList
        data={tareasFiltradas}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyTitle}>
              {cargando
                ? 'Cargando…'
                : tareas.length === 0
                  ? 'No tienes tareas pendientes'
                  : 'No hay coincidencias con la búsqueda'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TarjetaTarea
            item={item}
            onSelect={setTareaSeleccionada}
            onEdit={iniciarEdicion}
            onDelete={eliminarTarea}
            ocupado={guardando || cargando || importando}
          />
        )}
      />

      <ModalDetalle
        tarea={tareaSeleccionada}
        onClose={() => setTareaSeleccionada(null)}
      />
    </SafeAreaView>
  );
}
