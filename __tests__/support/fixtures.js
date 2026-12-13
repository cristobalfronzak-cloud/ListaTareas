const sqlite = require('./sqliteMock');
const { registrarUsuarioEnBase } = require('../../src/storage/tareas');

async function limpiarAlmacenamiento() {
  await sqlite.clearDatabase();
}

async function crearUsuario(id, correo = `${id}@example.com`) {
  return registrarUsuarioEnBase({
    id,
    correo,
    correoNormalizado: correo.toLowerCase(),
    passwordSalt: '00112233445566778899aabbccddeeff',
    passwordHash: 'aa'.repeat(32),
    algoritmo: 'PBKDF2-HMAC-SHA256',
    iteraciones: 600000,
    fechaCreacion: '2025-01-01T00:00:00.000Z',
  });
}

function crearTarea(id, usuarioId, cambios = {}) {
  return {
    id,
    usuarioId,
    titulo: `Tarea ${id}`,
    descripcion: 'Descripción de prueba',
    prioridad: 'Media',
    estado: 'pendiente',
    fechaCreacion: '2025-01-02T00:00:00.000Z',
    fotoUri: null,
    latitud: null,
    longitud: null,
    ...cambios,
  };
}

module.exports = { limpiarAlmacenamiento, crearUsuario, crearTarea };
