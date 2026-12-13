import {
  contarOperacionesPendientes,
  marcarOperacionSincronizada,
  obtenerOperacionesPendientes,
  registrarFalloOperacion,
} from '../storage/tareas';

const JSONPLACEHOLDER_TODOS_URL = 'https://jsonplaceholder.typicode.com/todos';

function transformarTodo(todo, importedAt, usuarioId) {
  if (
    !todo ||
    !Number.isInteger(todo.id) ||
    !Number.isInteger(todo.userId) ||
    typeof todo.title !== 'string' ||
    typeof todo.completed !== 'boolean'
  ) {
    throw new Error('La API devolvió una tarea con formato inválido.');
  }

  return {
    id: `jsonplaceholder-${todo.userId}-${todo.id}`,
    usuarioId,
    titulo: todo.title,
    descripcion: `Importada desde JSONPlaceholder (usuario ${todo.userId}).`,
    prioridad: 'Baja',
    estado: todo.completed ? 'completada' : 'pendiente',
    fechaCreacion: importedAt,
    fotoUri: null,
    latitud: null,
    longitud: null,
  };
}

export async function importarTareasJsonPlaceholder({ signal, usuarioId } = {}) {
  if (typeof usuarioId !== 'string' || !usuarioId.trim()) {
    throw new Error('Se requiere una sesión activa para importar tareas.');
  }
  const response = await fetch(JSONPLACEHOLDER_TODOS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    const error = new Error(`JSONPlaceholder respondió HTTP ${response.status}.`);
    error.status = response.status;
    error.retryable = response.status >= 500 || response.status === 429;
    throw error;
  }

  const todos = await response.json();
  if (!Array.isArray(todos)) {
    throw new Error('JSONPlaceholder devolvió una respuesta que no es una lista.');
  }

  const importedAt = new Date().toISOString();
  return todos.map((todo) => transformarTodo(todo, importedAt, usuarioId));
}

function crearErrorHttp(response) {
  const error = new Error(`El servidor respondió HTTP ${response.status}.`);
  error.status = response.status;
  error.retryable = response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500;
  return error;
}

/**
 * Adaptador para un backend REST persistente con rutas /tasks.
 * El backend debe aceptar IDs de cliente estables e implementar idempotencia
 * para POST usando Idempotency-Key para tolerar reintentos tras cortes de red.
 */
export function crearClienteTaskApi({ baseUrl, fetchImpl = fetch, getHeaders = async () => ({}) }) {
  if (!baseUrl) throw new Error('Se requiere baseUrl para configurar el backend de tareas.');
  const root = baseUrl.replace(/\/+$/, '');

  const request = async (path, { method = 'GET', body, idempotencyKey, signal } = {}) => {
    const extraHeaders = await getHeaders();
    const headers = {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...extraHeaders,
    };
    const response = await fetchImpl(`${root}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal,
    });

    if (!response.ok) throw crearErrorHttp(response);
    if (response.status === 204) return null;
    return response.json();
  };

  return {
    supportsPersistentSync: true,
    async importTasks({ signal } = {}) {
      const tasks = await request('/tasks', { signal });
      if (!Array.isArray(tasks)) throw new Error('El backend debe devolver una lista de tareas.');
      return tasks;
    },
    async syncOperation(operation) {
      const id = encodeURIComponent(operation.tareaId);
      switch (operation.tipo) {
        case 'CREATE':
          return request('/tasks', {
            method: 'POST',
            body: operation.payload,
            idempotencyKey: operation.tareaId,
          });
        case 'UPDATE':
          return request(`/tasks/${id}`, { method: 'PUT', body: operation.payload });
        case 'DELETE':
          return request(`/tasks/${id}`, { method: 'DELETE' });
        default:
          throw new Error(`Tipo de operación desconocido: ${operation.tipo}`);
      }
    },
  };
}

// JSONPlaceholder permite importar datos, pero sus escrituras son simuladas.
export const taskApi = {
  supportsPersistentSync: false,
  importTasks: importarTareasJsonPlaceholder,
};

export async function sincronizarOperacionesPendientes(api = taskApi, { usuarioId, forzar = false } = {}) {
  if (typeof usuarioId !== 'string' || !usuarioId.trim()) {
    throw new Error('Se requiere una sesión activa para procesar operaciones pendientes.');
  }
  const totalAntes = await contarOperacionesPendientes(usuarioId);
  if (!api.supportsPersistentSync || typeof api.syncOperation !== 'function') {
    return { procesadas: 0, pendientes: totalAntes, backendNoPersistente: true, fallidas: 0 };
  }

  const operaciones = await obtenerOperacionesPendientes(usuarioId, { forzar });
  let procesadas = 0;
  let fallidas = 0;

  for (const operacion of operaciones) {
    try {
      await api.syncOperation(operacion);
      await marcarOperacionSincronizada(operacion.tareaId, usuarioId, operacion.revision);
      procesadas += 1;
    } catch (error) {
      await registrarFalloOperacion(operacion.tareaId, usuarioId, operacion.revision, error);
      fallidas += 1;
    }
  }

  return {
    procesadas,
    pendientes: await contarOperacionesPendientes(usuarioId),
    backendNoPersistente: false,
    fallidas,
  };
}
