import * as SQLite from 'expo-sqlite';
import { referenciaFotograficaPersistidaValida } from '../services/fotografias';

const DATABASE_NAME = 'lista-tareas.db';
let databasePromise;

async function openDatabase() {
  const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await database.execAsync('PRAGMA journal_mode = WAL;');
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id TEXT PRIMARY KEY NOT NULL,
      correo TEXT NOT NULL,
      correo_normalizado TEXT NOT NULL UNIQUE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      algoritmo TEXT NOT NULL,
      iteraciones INTEGER NOT NULL,
      fecha_creacion TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tareas (
      id TEXT PRIMARY KEY NOT NULL,
      titulo TEXT NOT NULL,
      descripcion TEXT NOT NULL,
      prioridad TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      fecha_creacion TEXT NOT NULL,
      foto_uri TEXT,
      latitud REAL,
      longitud REAL,
      usuario_id TEXT,
      CHECK (
        (latitud IS NULL AND longitud IS NULL) OR
        (latitud IS NOT NULL AND longitud IS NOT NULL)
      )
    );
    CREATE TABLE IF NOT EXISTS operaciones_pendientes (
      tarea_id TEXT PRIMARY KEY NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('CREATE', 'UPDATE', 'DELETE')),
      payload TEXT NOT NULL,
      creada_en TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      intentos INTEGER NOT NULL DEFAULT 0,
      proximo_intento_en INTEGER,
      ultimo_error TEXT,
      bloqueada INTEGER NOT NULL DEFAULT 0,
      usuario_id TEXT
    );
  `);

  // Migración en el mismo archivo SQLite: conserva tareas y la cola ya guardadas.
  const columnasTareas = await database.getAllAsync('PRAGMA table_info(tareas)');
  if (!columnasTareas.some((columna) => columna.name === 'usuario_id')) {
    await database.execAsync('ALTER TABLE tareas ADD COLUMN usuario_id TEXT;');
  }
  const columnasOperaciones = await database.getAllAsync('PRAGMA table_info(operaciones_pendientes)');
  if (!columnasOperaciones.some((columna) => columna.name === 'usuario_id')) {
    await database.execAsync('ALTER TABLE operaciones_pendientes ADD COLUMN usuario_id TEXT;');
  }

  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS tareas_usuario_fecha
      ON tareas(usuario_id, fecha_creacion DESC);
    CREATE INDEX IF NOT EXISTS operaciones_usuario_reintento
      ON operaciones_pendientes(usuario_id, bloqueada, proximo_intento_en);
    CREATE TRIGGER IF NOT EXISTS tareas_requieren_propietario_al_insertar
    BEFORE INSERT ON tareas
    WHEN NEW.usuario_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM usuarios WHERE id = NEW.usuario_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'tarea_requires_existing_owner');
    END;
    CREATE TRIGGER IF NOT EXISTS tareas_protegen_propietario_al_actualizar
    BEFORE UPDATE OF usuario_id ON tareas
    WHEN NEW.usuario_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM usuarios WHERE id = NEW.usuario_id
    ) OR (OLD.usuario_id IS NOT NULL AND OLD.usuario_id <> NEW.usuario_id)
    BEGIN
      SELECT RAISE(ABORT, 'tarea_owner_is_immutable');
    END;
    CREATE TRIGGER IF NOT EXISTS operaciones_requieren_propietario_al_insertar
    BEFORE INSERT ON operaciones_pendientes
    WHEN NEW.usuario_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM usuarios WHERE id = NEW.usuario_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'operation_requires_existing_owner');
    END;
    CREATE TRIGGER IF NOT EXISTS operaciones_protegen_propietario_al_actualizar
    BEFORE UPDATE OF usuario_id ON operaciones_pendientes
    WHEN NEW.usuario_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM usuarios WHERE id = NEW.usuario_id
    ) OR (OLD.usuario_id IS NOT NULL AND OLD.usuario_id <> NEW.usuario_id)
    BEGIN
      SELECT RAISE(ABORT, 'operation_owner_is_immutable');
    END;
  `);
  return database;
}

async function getDatabase() {
  if (!databasePromise) {
    databasePromise = openDatabase().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

async function asegurarUsuarioExiste(executor, usuarioId) {
  const usuario = await executor.getFirstAsync('SELECT id FROM usuarios WHERE id = ?', usuarioId);
  if (!usuario) throw new Error('La cuenta activa ya no existe en el almacenamiento local.');
}

function requireUserId(usuarioId) {
  if (typeof usuarioId !== 'string' || !usuarioId.trim()) {
    throw new Error('Se requiere una sesión activa para acceder a las tareas.');
  }
  return usuarioId;
}

function mapRowToTask(row) {
  const fotoUri = referenciaFotograficaPersistidaValida(row.foto_uri, row.usuario_id)
    ? row.foto_uri
    : null;
  return {
    id: row.id,
    usuarioId: row.usuario_id,
    titulo: row.titulo,
    descripcion: row.descripcion,
    prioridad: row.prioridad,
    estado: row.estado,
    fechaCreacion: row.fecha_creacion,
    fotoUri,
    latitud: row.latitud,
    longitud: row.longitud,
  };
}

function mapRowToOperation(row) {
  const payloadGuardado = JSON.parse(row.payload);
  const payload = payloadGuardado && typeof payloadGuardado === 'object' && !Array.isArray(payloadGuardado)
    ? { ...payloadGuardado, id: row.tarea_id, usuarioId: row.usuario_id }
    : { id: row.tarea_id, usuarioId: row.usuario_id };
  return {
    tareaId: row.tarea_id,
    usuarioId: row.usuario_id,
    tipo: row.tipo,
    payload,
    creadaEn: row.creada_en,
    revision: row.revision,
    intentos: row.intentos,
    proximoIntentoEn: row.proximo_intento_en,
    ultimoError: row.ultimo_error,
    bloqueada: row.bloqueada === 1,
  };
}

function validarTarea(tarea, usuarioId) {
  if (!tarea || typeof tarea !== 'object') throw new Error('La tarea tiene un formato inválido.');
  if (typeof tarea.id !== 'string' || !tarea.id.trim() || tarea.id.length > 512) {
    throw new Error('La tarea no tiene un identificador válido.');
  }
  if (typeof tarea.titulo !== 'string' || !tarea.titulo.trim() || tarea.titulo.length > 500) {
    throw new Error('El título de la tarea no es válido.');
  }
  if (typeof tarea.descripcion !== 'string' || tarea.descripcion.length > 10000) {
    throw new Error('La descripción de la tarea no es válida.');
  }
  if (!['Baja', 'Media', 'Alta'].includes(tarea.prioridad)) {
    throw new Error('La prioridad de la tarea no es válida.');
  }
  if (!['pendiente', 'completada'].includes(tarea.estado)) {
    throw new Error('El estado de la tarea no es válido.');
  }
  if (typeof tarea.fechaCreacion !== 'string' || !Number.isFinite(Date.parse(tarea.fechaCreacion))) {
    throw new Error('La fecha de creación de la tarea no es válida.');
  }
  if (tarea.fotoUri != null && typeof tarea.fotoUri !== 'string') {
    throw new Error('La referencia de fotografía no es válida.');
  }
  if (!referenciaFotograficaPersistidaValida(tarea.fotoUri, usuarioId)) {
    throw new Error('La fotografía no pertenece a esta cuenta o no está guardada localmente.');
  }
  const latitudValida = tarea.latitud === null || (
    Number.isFinite(tarea.latitud) && tarea.latitud >= -90 && tarea.latitud <= 90
  );
  const longitudValida = tarea.longitud === null || (
    Number.isFinite(tarea.longitud) && tarea.longitud >= -180 && tarea.longitud <= 180
  );
  if (!latitudValida || !longitudValida || (tarea.latitud === null) !== (tarea.longitud === null)) {
    throw new Error('Las coordenadas de la tarea no son válidas.');
  }
  return { ...tarea, fotoUri: tarea.fotoUri || null, usuarioId };
}

async function encolarOperacion(transaction, tipoSolicitado, tarea, usuarioId) {
  const existente = await transaction.getFirstAsync(
    'SELECT usuario_id, tipo, creada_en, revision FROM operaciones_pendientes WHERE tarea_id = ?',
    tarea.id,
  );
  if (existente && existente.usuario_id !== usuarioId) {
    throw new Error('No se puede modificar una operación de otra cuenta.');
  }

  if (tipoSolicitado === 'DELETE' && existente?.tipo === 'CREATE') {
    await transaction.runAsync(
      'DELETE FROM operaciones_pendientes WHERE tarea_id = ? AND usuario_id = ?',
      tarea.id,
      usuarioId,
    );
    return;
  }

  let tipo = tipoSolicitado;
  if (tipoSolicitado === 'UPDATE' && existente?.tipo === 'CREATE') {
    tipo = 'CREATE';
  } else if (tipoSolicitado === 'UPDATE' && existente?.tipo === 'DELETE') {
    tipo = 'DELETE';
  }

  const creadaEn = existente?.creada_en || new Date().toISOString();
  const revision = (existente?.revision || 0) + 1;
  await transaction.runAsync(
    `INSERT INTO operaciones_pendientes (
      tarea_id, tipo, payload, creada_en, revision, intentos,
      proximo_intento_en, ultimo_error, bloqueada, usuario_id
    ) VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, 0, ?)
    ON CONFLICT(tarea_id) DO UPDATE SET
      tipo = excluded.tipo,
      payload = excluded.payload,
      revision = excluded.revision,
      intentos = 0,
      proximo_intento_en = NULL,
      ultimo_error = NULL,
      bloqueada = 0,
      usuario_id = excluded.usuario_id
    WHERE operaciones_pendientes.usuario_id = excluded.usuario_id`,
    tarea.id,
    tipo,
    JSON.stringify(tarea),
    creadaEn,
    revision,
    usuarioId,
  );
}

export async function registrarUsuarioEnBase(usuario) {
  if (!usuario?.id || !usuario?.correoNormalizado || !usuario?.passwordSalt || !usuario?.passwordHash) {
    throw new Error('Los datos de registro están incompletos.');
  }
  const database = await getDatabase();
  return database.withExclusiveTransactionAsync(async (transaction) => {
    const existente = await transaction.getFirstAsync(
      'SELECT id FROM usuarios WHERE correo_normalizado = ?',
      usuario.correoNormalizado,
    );
    if (existente) {
      const error = new Error('Ya existe una cuenta con ese correo electrónico.');
      error.code = 'EMAIL_TAKEN';
      throw error;
    }

    const cantidadUsuarios = await transaction.getFirstAsync('SELECT COUNT(*) AS cantidad FROM usuarios');
    await transaction.runAsync(
      `INSERT INTO usuarios (
        id, correo, correo_normalizado, password_salt, password_hash,
        algoritmo, iteraciones, fecha_creacion
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      usuario.id,
      usuario.correo,
      usuario.correoNormalizado,
      usuario.passwordSalt,
      usuario.passwordHash,
      usuario.algoritmo,
      usuario.iteraciones,
      usuario.fechaCreacion,
    );

    // Las filas anteriores a la autenticación se asignan una sola vez al primer usuario.
    if ((cantidadUsuarios?.cantidad || 0) === 0) {
      await transaction.runAsync(
        'UPDATE tareas SET usuario_id = ? WHERE usuario_id IS NULL',
        usuario.id,
      );
      const operacionesLegacy = await transaction.getAllAsync(
        'SELECT tarea_id, payload FROM operaciones_pendientes WHERE usuario_id IS NULL',
      );
      for (const operacion of operacionesLegacy) {
        let payload;
        try {
          payload = JSON.stringify({ ...JSON.parse(operacion.payload), usuarioId: usuario.id });
        } catch {
          throw new Error('No se pudo migrar una operación pendiente antigua.');
        }
        await transaction.runAsync(
          'UPDATE operaciones_pendientes SET usuario_id = ?, payload = ? WHERE tarea_id = ? AND usuario_id IS NULL',
          usuario.id,
          payload,
          operacion.tarea_id,
        );
      }
    }
    return { id: usuario.id, correo: usuario.correo };
  });
}

export async function obtenerCredencialPorCorreo(correoNormalizado) {
  const database = await getDatabase();
  return database.getFirstAsync(
    `SELECT id, correo, correo_normalizado, password_salt, password_hash, algoritmo, iteraciones
    FROM usuarios WHERE correo_normalizado = ?`,
    correoNormalizado,
  );
}

export async function obtenerUsuarioPorId(id) {
  const database = await getDatabase();
  const row = await database.getFirstAsync('SELECT id, correo FROM usuarios WHERE id = ?', id);
  return row ? { id: row.id, correo: row.correo } : null;
}

export async function obtenerTareas(usuarioId) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  await asegurarUsuarioExiste(database, propietario);
  const rows = await database.getAllAsync(
    'SELECT * FROM tareas WHERE usuario_id = ? ORDER BY fecha_creacion DESC, id DESC',
    propietario,
  );
  return rows.map(mapRowToTask);
}

export async function guardarTareaEnBase(tarea, tipoOperacion = null) {
  const propietario = requireUserId(tarea?.usuarioId);
  const tareaValidada = validarTarea(tarea, propietario);
  const database = await getDatabase();
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await asegurarUsuarioExiste(transaction, propietario);
    const existente = await transaction.getFirstAsync(
      'SELECT usuario_id FROM tareas WHERE id = ?',
      tareaValidada.id,
    );
    if (existente && existente.usuario_id !== propietario) {
      throw new Error('No puedes modificar tareas de otra cuenta.');
    }
    const resultado = await transaction.runAsync(
      `INSERT INTO tareas (
        id, titulo, descripcion, prioridad, estado, fecha_creacion,
        foto_uri, latitud, longitud, usuario_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        titulo = excluded.titulo,
        descripcion = excluded.descripcion,
        prioridad = excluded.prioridad,
        estado = excluded.estado,
        fecha_creacion = excluded.fecha_creacion,
        foto_uri = excluded.foto_uri,
        latitud = excluded.latitud,
        longitud = excluded.longitud
      WHERE tareas.usuario_id = excluded.usuario_id`,
      tareaValidada.id,
      tareaValidada.titulo.trim(),
      tareaValidada.descripcion,
      tareaValidada.prioridad,
      tareaValidada.estado,
      tareaValidada.fechaCreacion,
      tareaValidada.fotoUri || null,
      tareaValidada.latitud,
      tareaValidada.longitud,
      propietario,
    );
    if (resultado.changes === 0) throw new Error('No se pudo guardar la tarea para esta cuenta.');

    if (tipoOperacion) {
      if (!['CREATE', 'UPDATE'].includes(tipoOperacion)) throw new Error('Tipo de operación local inválido.');
      await encolarOperacion(transaction, tipoOperacion, tareaValidada, propietario);
    }
  });
}

export async function importarTareasEnBase(tareas, usuarioId) {
  const propietario = requireUserId(usuarioId);
  if (!Array.isArray(tareas)) throw new Error('La importación debe ser una lista de tareas.');

  const database = await getDatabase();
  let cantidadInsertada = 0;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await asegurarUsuarioExiste(transaction, propietario);
    for (const tarea of tareas) {
      const validada = validarTarea(tarea, propietario);
      let id = validada.id;
      const idExistente = await transaction.getFirstAsync(
        'SELECT usuario_id FROM tareas WHERE id = ?',
        id,
      );
      if (idExistente && idExistente.usuario_id !== propietario) {
        id = `import-${propietario}-${validada.id}`;
      }
      const resultado = await transaction.runAsync(
        `INSERT OR IGNORE INTO tareas (
          id, titulo, descripcion, prioridad, estado, fecha_creacion,
          foto_uri, latitud, longitud, usuario_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        validada.titulo.trim(),
        validada.descripcion,
        validada.prioridad,
        validada.estado,
        validada.fechaCreacion,
        null,
        validada.latitud,
        validada.longitud,
        propietario,
      );
      cantidadInsertada += resultado.changes;
    }
  });
  return cantidadInsertada;
}

export async function eliminarTareaDeBase(id, usuarioId) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  let eliminada = false;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await asegurarUsuarioExiste(transaction, propietario);
    const row = await transaction.getFirstAsync(
      'SELECT * FROM tareas WHERE id = ? AND usuario_id = ?',
      id,
      propietario,
    );
    if (!row) return;

    await encolarOperacion(transaction, 'DELETE', mapRowToTask(row), propietario);
    const result = await transaction.runAsync(
      'DELETE FROM tareas WHERE id = ? AND usuario_id = ?',
      id,
      propietario,
    );
    eliminada = result.changes > 0;
  });
  return eliminada;
}

export async function contarOperacionesPendientes(usuarioId) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  await asegurarUsuarioExiste(database, propietario);
  const row = await database.getFirstAsync(
    'SELECT COUNT(*) AS cantidad FROM operaciones_pendientes WHERE usuario_id = ?',
    propietario,
  );
  return row?.cantidad || 0;
}

export async function obtenerProximoIntentoPendiente(usuarioId) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  await asegurarUsuarioExiste(database, propietario);
  const row = await database.getFirstAsync(
    `SELECT MIN(proximo_intento_en) AS proximo
    FROM operaciones_pendientes
    WHERE usuario_id = ? AND bloqueada = 0 AND proximo_intento_en IS NOT NULL`,
    propietario,
  );
  return row?.proximo ?? null;
}

export async function obtenerOperacionesPendientes(usuarioId, { forzar = false } = {}) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  await asegurarUsuarioExiste(database, propietario);
  const rows = forzar
    ? await database.getAllAsync(
        'SELECT * FROM operaciones_pendientes WHERE usuario_id = ? ORDER BY creada_en ASC, tarea_id ASC',
        propietario,
      )
    : await database.getAllAsync(
        `SELECT * FROM operaciones_pendientes
        WHERE usuario_id = ? AND bloqueada = 0
          AND (proximo_intento_en IS NULL OR proximo_intento_en <= ?)
        ORDER BY creada_en ASC, tarea_id ASC`,
        propietario,
        Date.now(),
      );
  return rows.map(mapRowToOperation);
}

export async function marcarOperacionSincronizada(tareaId, usuarioId, revision) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  await asegurarUsuarioExiste(database, propietario);
  const result = await database.runAsync(
    'DELETE FROM operaciones_pendientes WHERE tarea_id = ? AND usuario_id = ? AND revision = ?',
    tareaId,
    propietario,
    revision,
  );
  return result.changes > 0;
}

export async function registrarFalloOperacion(tareaId, usuarioId, revision, error) {
  const propietario = requireUserId(usuarioId);
  const database = await getDatabase();
  const message = error?.message || String(error || 'Error de sincronización');
  const retryable = error?.retryable !== false;

  await database.withExclusiveTransactionAsync(async (transaction) => {
    await asegurarUsuarioExiste(transaction, propietario);
    const row = await transaction.getFirstAsync(
      'SELECT intentos FROM operaciones_pendientes WHERE tarea_id = ? AND usuario_id = ? AND revision = ?',
      tareaId,
      propietario,
      revision,
    );
    if (!row) return;

    const intentos = row.intentos + 1;
    const demora = Math.min(15000 * 2 ** Math.min(intentos - 1, 6), 15 * 60 * 1000);
    await transaction.runAsync(
      `UPDATE operaciones_pendientes
      SET intentos = ?,
          proximo_intento_en = ?,
          ultimo_error = ?,
          bloqueada = ?
      WHERE tarea_id = ? AND usuario_id = ? AND revision = ?`,
      intentos,
      retryable ? Date.now() + demora : null,
      message.slice(0, 500),
      retryable ? 0 : 1,
      tareaId,
      propietario,
      revision,
    );
  });
}
