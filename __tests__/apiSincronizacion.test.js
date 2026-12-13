const { limpiarAlmacenamiento, crearUsuario, crearTarea } = require('./support/fixtures');
const {
  contarOperacionesPendientes,
  eliminarTareaDeBase,
  guardarTareaEnBase,
  importarTareasEnBase,
  obtenerOperacionesPendientes,
  obtenerProximoIntentoPendiente,
  obtenerTareas,
} = require('../src/storage/tareas');
const { importarTareasJsonPlaceholder, sincronizarOperacionesPendientes, taskApi } = require('../src/services/taskApi');

const todo = { id: 1, userId: 9, title: 'Comprar pan', completed: false };

beforeEach(async () => {
  await limpiarAlmacenamiento();
  global.fetch = jest.fn();
  await crearUsuario('user-a');
});

describe('importación API', () => {
  test('importa respuestas válidas y asigna el propietario activo', async () => {
    await crearUsuario('user-b');
    global.fetch.mockResolvedValue({ ok: true, json: async () => [todo] });
    const imported = await importarTareasJsonPlaceholder({ usuarioId: 'user-a' });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://jsonplaceholder.typicode.com/todos',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(imported).toMatchObject([{ id: 'jsonplaceholder-9-1', usuarioId: 'user-a', titulo: 'Comprar pan' }]);
    expect(await importarTareasEnBase(imported, 'user-a')).toBe(1);
    expect(await importarTareasEnBase(imported, 'user-a')).toBe(0);
    expect(await importarTareasEnBase(imported, 'user-b')).toBe(1);
    await expect(obtenerTareas('user-a')).resolves.toMatchObject([
      { id: 'jsonplaceholder-9-1', usuarioId: 'user-a' },
    ]);
    await expect(obtenerTareas('user-b')).resolves.toMatchObject([
      { id: 'import-user-b-jsonplaceholder-9-1', usuarioId: 'user-b' },
    ]);
  });

  test('acepta respuesta vacía y reporta HTTP 503 y errores de conectividad', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => [] });
    await expect(importarTareasJsonPlaceholder({ usuarioId: 'user-a' })).resolves.toEqual([]);

    global.fetch.mockResolvedValueOnce({ ok: false, status: 503 });
    await expect(importarTareasJsonPlaceholder({ usuarioId: 'user-a' }))
      .rejects.toMatchObject({ status: 503, retryable: true });

    global.fetch.mockRejectedValueOnce(new TypeError('network unavailable'));
    await expect(importarTareasJsonPlaceholder({ usuarioId: 'user-a' }))
      .rejects.toThrow('network unavailable');
  });

  test('rechaza elementos mal formados en la respuesta externa', async () => {
    global.fetch.mockResolvedValue({ ok: true, json: async () => [{ id: '1' }] });
    await expect(importarTareasJsonPlaceholder({ usuarioId: 'user-a' }))
      .rejects.toThrow('La API devolvió una tarea con formato inválido.');
  });
});

describe('cola offline', () => {
  test('registra CREATE, UPDATE y DELETE y consolida estados por tarea', async () => {
    const task = crearTarea('task-create', 'user-a');
    await guardarTareaEnBase(task, 'CREATE');
    await guardarTareaEnBase({ ...task, titulo: 'Actualizada' }, 'UPDATE');
    await expect(obtenerOperacionesPendientes('user-a')).resolves.toMatchObject([
      { tipo: 'CREATE', revision: 2, payload: { titulo: 'Actualizada' } },
    ]);

    const persisted = crearTarea('task-existing', 'user-a');
    await guardarTareaEnBase(persisted);
    await guardarTareaEnBase({ ...persisted, titulo: 'Cambio' }, 'UPDATE');
    await eliminarTareaDeBase('task-existing', 'user-a');
    await expect(obtenerOperacionesPendientes('user-a')).resolves.toMatchObject([
      { tareaId: 'task-create', tipo: 'CREATE' },
      { tareaId: 'task-existing', tipo: 'DELETE' },
    ]);
  });

  test('calcula espera exponencial y conserva la operación después de fallos transitorios', async () => {
    const task = crearTarea('retry-task', 'user-a');
    await guardarTareaEnBase(task, 'CREATE');
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000000);
    const api = { supportsPersistentSync: true, syncOperation: jest.fn().mockRejectedValue(new Error('server unavailable')) };

    await expect(sincronizarOperacionesPendientes(api, { usuarioId: 'user-a' }))
      .resolves.toMatchObject({ procesadas: 0, pendientes: 1, fallidas: 1 });
    expect(await obtenerProximoIntentoPendiente('user-a')).toBe(1015000);

    await sincronizarOperacionesPendientes(api, { usuarioId: 'user-a', forzar: true });
    expect(await obtenerProximoIntentoPendiente('user-a')).toBe(1030000);
    expect(await contarOperacionesPendientes('user-a')).toBe(1);
    now.mockRestore();
  });

  test('conserva la cola local cuando el adaptador no admite escrituras persistentes', async () => {
    await guardarTareaEnBase(crearTarea('demo-write', 'user-a'), 'CREATE');

    await expect(sincronizarOperacionesPendientes(taskApi, { usuarioId: 'user-a' }))
      .resolves.toEqual({ procesadas: 0, pendientes: 1, backendNoPersistente: true, fallidas: 0 });
    expect(await contarOperacionesPendientes('user-a')).toBe(1);
    expect(taskApi.supportsPersistentSync).toBe(false);
  });

  test('envía y elimina una operación sólo después de éxito del adaptador persistente', async () => {
    await guardarTareaEnBase(crearTarea('sync-task', 'user-a'), 'CREATE');
    const api = { supportsPersistentSync: true, syncOperation: jest.fn().mockResolvedValue({ ok: true }) };

    await expect(sincronizarOperacionesPendientes(api, { usuarioId: 'user-a' }))
      .resolves.toMatchObject({ procesadas: 1, pendientes: 0, backendNoPersistente: false });
    expect(api.syncOperation).toHaveBeenCalledWith(expect.objectContaining({
      tareaId: 'sync-task', usuarioId: 'user-a', tipo: 'CREATE',
    }));
  });
});
