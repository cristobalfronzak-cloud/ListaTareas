const sqlite = require('./support/sqliteMock');
const { crearUsuario, crearTarea, limpiarAlmacenamiento } = require('./support/fixtures');
const {
  eliminarTareaDeBase,
  guardarTareaEnBase,
  obtenerOperacionesPendientes,
  obtenerTareas,
} = require('../src/storage/tareas');
const { obtenerCoordenadasOpcionales } = require('../src/services/ubicacion');
const location = require('./support/locationMock');

beforeEach(async () => {
  await limpiarAlmacenamiento();
  location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true });
  location.hasServicesEnabledAsync.mockResolvedValue(true);
  location.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: -33.45, longitude: -70.66 } });
});

describe('tareas y aislamiento SQLite', () => {
  test('crea, consulta y edita una tarea del propietario', async () => {
    await crearUsuario('user-a');
    const task = crearTarea('task-1', 'user-a');
    await guardarTareaEnBase(task, 'CREATE');

    expect(await obtenerTareas('user-a')).toEqual([task]);
    await guardarTareaEnBase({ ...task, titulo: 'Título editado', estado: 'completada' }, 'UPDATE');
    await expect(obtenerTareas('user-a')).resolves.toMatchObject([
      { id: 'task-1', titulo: 'Título editado', estado: 'completada', usuarioId: 'user-a' },
    ]);
    await expect(obtenerOperacionesPendientes('user-a')).resolves.toMatchObject([
      { tareaId: 'task-1', tipo: 'CREATE', usuarioId: 'user-a', revision: 2 },
    ]);
  });

  test('oculta tareas de otra cuenta e impide edición o reasignación de propietario', async () => {
    await crearUsuario('user-a');
    await crearUsuario('user-b');
    const task = crearTarea('private-task', 'user-a');
    await guardarTareaEnBase(task, 'CREATE');

    await expect(obtenerTareas('user-b')).resolves.toEqual([]);
    await expect(guardarTareaEnBase({ ...task, usuarioId: 'user-b', titulo: 'Intrusión' }))
      .rejects.toThrow('No puedes modificar tareas de otra cuenta.');
    expect(await eliminarTareaDeBase('private-task', 'user-b')).toBe(false);
    await expect(obtenerTareas('user-a')).resolves.toEqual([task]);

    const database = await sqlite.openDatabaseAsync('test');
    await expect(database.runAsync('UPDATE tareas SET usuario_id = ? WHERE id = ?', 'user-b', 'private-task'))
      .rejects.toThrow('tarea_owner_is_immutable');
    await expect(database.runAsync('UPDATE operaciones_pendientes SET usuario_id = ? WHERE tarea_id = ?', 'user-b', 'private-task'))
      .rejects.toThrow('operation_owner_is_immutable');
  });

  test('valida campos y rechaza coordenadas incompletas o fuera de rango', async () => {
    await crearUsuario('user-a');
    await expect(guardarTareaEnBase(crearTarea('bad-title', 'user-a', { titulo: '  ' })))
      .rejects.toThrow('El título de la tarea no es válido.');
    await expect(guardarTareaEnBase(crearTarea('bad-coordinates', 'user-a', { latitud: 91, longitud: 0 })))
      .rejects.toThrow('Las coordenadas de la tarea no son válidas.');
    await expect(obtenerTareas(''))
      .rejects.toThrow('Se requiere una sesión activa para acceder a las tareas.');
  });

  test('consolida CREATE/UPDATE y cancela CREATE/DELETE en la cola', async () => {
    await crearUsuario('user-a');
    const task = crearTarea('queued-task', 'user-a');
    await guardarTareaEnBase(task, 'CREATE');
    await guardarTareaEnBase({ ...task, titulo: 'Cambio local' }, 'UPDATE');
    await expect(obtenerOperacionesPendientes('user-a')).resolves.toMatchObject([
      { tareaId: 'queued-task', tipo: 'CREATE', revision: 2, payload: { titulo: 'Cambio local' } },
    ]);

    expect(await eliminarTareaDeBase('queued-task', 'user-a')).toBe(true);
    await expect(obtenerTareas('user-a')).resolves.toEqual([]);
    await expect(obtenerOperacionesPendientes('user-a')).resolves.toEqual([]);
  });

  test('permite crear una tarea sin coordenadas cuando el permiso GPS se rechaza', async () => {
    await crearUsuario('user-a');
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false });
    const gps = await obtenerCoordenadasOpcionales();
    const task = crearTarea('without-gps', 'user-a', {
      latitud: gps.coordenadas?.latitud ?? null,
      longitud: gps.coordenadas?.longitud ?? null,
    });

    await guardarTareaEnBase(task, 'CREATE');
    await expect(obtenerTareas('user-a')).resolves.toEqual([task]);
    expect(gps.advertencia).toMatch(/no se concedió el permiso GPS/);
  });
});
