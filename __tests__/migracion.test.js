const sqlite = require('./support/sqliteMock');
const { registrarUsuarioEnBase, obtenerOperacionesPendientes, obtenerTareas } = require('../src/storage/tareas');

test('migra tablas antiguas y conserva tarea y operación asignándolas al primer usuario', async () => {
  sqlite.closeDatabase();
  sqlite.crearEsquemaAntiguo();

  await registrarUsuarioEnBase({
    id: 'first-user', correo: 'first@example.com', correoNormalizado: 'first@example.com',
    passwordSalt: '0011', passwordHash: 'aabb', algoritmo: 'PBKDF2-HMAC-SHA256', iteraciones: 600000,
    fechaCreacion: '2025-01-03T00:00:00.000Z',
  });

  await expect(obtenerTareas('first-user')).resolves.toMatchObject([
    { id: 'legacy-task', usuarioId: 'first-user', titulo: 'Tarea antigua' },
  ]);
  await expect(obtenerOperacionesPendientes('first-user')).resolves.toMatchObject([
    { tareaId: 'legacy-task', usuarioId: 'first-user', tipo: 'CREATE', payload: { usuarioId: 'first-user' } },
  ]);
});
