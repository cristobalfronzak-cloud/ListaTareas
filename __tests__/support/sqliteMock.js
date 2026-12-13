const { DatabaseSync } = require('node:sqlite');

let database;

function getParams(values) {
  return values.length === 1 && Array.isArray(values[0]) ? values[0] : values;
}

function getDatabase() {
  if (!database) database = new DatabaseSync(':memory:');
  return database;
}

function wrap(db) {
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async getFirstAsync(sql, ...values) {
      return db.prepare(sql).get(...getParams(values)) ?? null;
    },
    async getAllAsync(sql, ...values) {
      return db.prepare(sql).all(...getParams(values));
    },
    async runAsync(sql, ...values) {
      const result = db.prepare(sql).run(...getParams(values));
      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async withExclusiveTransactionAsync(callback) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await callback(wrap(db));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function openDatabaseAsync() {
  return wrap(getDatabase());
}

function closeDatabase() {
  if (database) database.close();
  database = null;
}

async function clearDatabase() {
  const db = getDatabase();
  const existing = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    .map((row) => row.name)
    .filter((name) => name !== 'sqlite_sequence');
  if (existing.length === 0) return;
  db.exec('PRAGMA foreign_keys = OFF');
  for (const table of existing) db.exec(`DELETE FROM "${table.replaceAll('"', '""')}"`);
  db.exec('PRAGMA foreign_keys = ON');
}

function crearEsquemaAntiguo() {
  const db = getDatabase();
  db.exec(`
    CREATE TABLE tareas (
      id TEXT PRIMARY KEY NOT NULL,
      titulo TEXT NOT NULL,
      descripcion TEXT NOT NULL,
      prioridad TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      fecha_creacion TEXT NOT NULL,
      foto_uri TEXT,
      latitud REAL,
      longitud REAL
    );
    CREATE TABLE operaciones_pendientes (
      tarea_id TEXT PRIMARY KEY NOT NULL,
      tipo TEXT NOT NULL,
      payload TEXT NOT NULL,
      creada_en TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      intentos INTEGER NOT NULL DEFAULT 0,
      proximo_intento_en INTEGER,
      ultimo_error TEXT,
      bloqueada INTEGER NOT NULL DEFAULT 0
    );
  `);
  db.prepare(`INSERT INTO tareas (
    id, titulo, descripcion, prioridad, estado, fecha_creacion
  ) VALUES (?, ?, ?, ?, ?, ?)`).run(
    'legacy-task', 'Tarea antigua', 'Descripción anterior', 'Baja', 'pendiente', '2025-01-02T00:00:00.000Z',
  );
  db.prepare(`INSERT INTO operaciones_pendientes (
    tarea_id, tipo, payload, creada_en
  ) VALUES (?, ?, ?, ?)`).run(
    'legacy-task', 'CREATE', JSON.stringify({ id: 'legacy-task', titulo: 'Tarea antigua' }), '2025-01-02T00:00:00.000Z',
  );
}

module.exports = { openDatabaseAsync, clearDatabase, closeDatabase, crearEsquemaAntiguo };
